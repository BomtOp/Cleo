"""One calendar: events, shifts, meetings, rehearsals, deadlines, bookings, exams and holidays, each shown only to people who may see it."""
import secrets
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field
from sqlalchemy import or_, select

from ..core.config import settings
from ..core.db import now
from ..core.errors import forbidden, invalid, not_found
from ..core.history import audit
from ..core.idempotency import Key, once
from ..core.permissions import INSIDE, MANAGE, PUBLIC, club_role, event_role, get_event, need_club, runs_team
from ..core.security import DB, Me
from ..models import (
    Assignment, Booking, CalendarEntry, Club, ClubMembership, Custody, Event, EventMember, EventPost, EventTeam, Paper, Permission, Registration, Resource, RunItem, SponsorDeliverable, Task, User)
from ..services import clashes
from ..services.notify import tell
from .clubs import get_or_404
from .comms import _ics_dt, _ics_escape

router = APIRouter(tags=["calendar"])
KIND = Literal["meeting", "rehearsal", "academic", "holiday", "other"]
LONGEST = timedelta(days=100)


def item(kind: str, row_id: int, title: str, a: datetime, b: datetime, *, detail: str = "", link: str = "", event: Event | None = None, club: str = "", own: bool = False, note: str = "") -> dict:
    return {"id": f"{kind}-{row_id}", "kind": kind, "title": title, "starts_at": a, "ends_at": b, "detail": detail, "link": link, "event_id": event.id if event else None, "club": club, "can_edit": own, "note": note}


def gather(db, user: User, a: datetime, b: datetime, *, mine: bool = False, club_id: int | None = None, event_id: int | None = None, team_id: int | None = None) -> list[dict]:
    """Everything between two moments. `mine` keeps what this person has to be at; the ids narrow it to one club, event or department."""
    out: list[dict] = []
    during = lambda m: (m.starts_at < b, m.ends_at > a)
    clubs = dict(db.execute(select(Club.id, Club.name).where(Club.institution_id == user.institution_id)).all())
    my_clubs = set(db.scalars(select(ClubMembership.club_id).where(ClubMembership.user_id == user.id, ClubMembership.status == "active")))
    q = select(Event).where(Event.institution_id == user.institution_id, Event.status != "cancelled")
    if club_id:
        q = q.where(Event.club_id == club_id)
    if event_id:
        q = q.where(Event.id == event_id)
    events = {e.id: e for e in db.scalars(q)}
    roles = {i: event_role(db, user, e) for i, e in events.items()}
    events = {i: e for i, e in events.items() if roles[i] != "guest" or e.status in PUBLIC}
    inside = [i for i in events if roles[i] in INSIDE]
    office = [i for i in events if roles[i] in (*MANAGE, "faculty")]
    going = set(db.scalars(select(Registration.event_id).where(Registration.user_id == user.id, Registration.status == "confirmed")))
    placed = set(db.scalars(select(EventPost.event_id).where(EventPost.user_id == user.id))) | set(db.scalars(select(EventMember.event_id).where(EventMember.user_id == user.id)))
    teams = dict(db.execute(select(EventTeam.id, EventTeam.name).where(EventTeam.event_id.in_(inside))).all())

    if not team_id:
        for e in events.values():
            if e.starts_at < b and e.ends_at > a and (not mine or e.id in going | placed):
                out.append(item("event", e.id, e.name, e.starts_at, e.ends_at, detail=clubs[e.club_id], link=f"/events/{e.id}", event=e, club=clubs[e.club_id], note="" if e.status in PUBLIC else "Not announced yet"))
    if event_id and not team_id:
        for r in db.scalars(select(RunItem).where(RunItem.event_id.in_(events), RunItem.status != "cancelled", *during(RunItem))):
            out.append(item("programme", r.id, r.title, r.starts_at, r.ends_at, detail=db.get(Resource, r.resource_id).name if r.resource_id else "", link=f"/events/{r.event_id}/schedule", event=events[r.event_id]))
    # Shifts: your own always. Someone else's only inside an event you help run.
    shifts = select(Assignment).join(Task).where(Assignment.status.in_(("offered", "accepted", "active", "completed")), Task.event_id.in_(events), *during(Assignment))
    if team_id:
        shifts = shifts.where(Task.team_id == team_id)
    elif not event_id or roles.get(event_id) not in INSIDE:
        shifts = shifts.where(Assignment.user_id == user.id)
    if mine:
        shifts = shifts.where(Assignment.user_id == user.id)
    for s in db.scalars(shifts):
        own = s.user_id == user.id
        out.append(item("shift", s.id, s.task.title if own else f"{s.user.name}: {s.task.title}", s.starts_at, s.ends_at, detail=events[s.task.event_id].name, link="/me" if own else f"/events/{s.task.event_id}/crew", event=events[s.task.event_id], note="Not answered yet" if s.status == "offered" else ""))
    entries = select(CalendarEntry).where(CalendarEntry.institution_id == user.institution_id, *during(CalendarEntry), or_(
        CalendarEntry.event_id.in_(inside), CalendarEntry.event_id.is_(None) & or_(CalendarEntry.club_id.is_(None), CalendarEntry.club_id.in_(clubs if user.campus_role == "admin" else my_clubs))))
    if event_id:
        entries = entries.where(or_(CalendarEntry.event_id == event_id, CalendarEntry.club_id.is_(None) & CalendarEntry.event_id.is_(None)))
    if club_id:
        entries = entries.where(or_(CalendarEntry.club_id == club_id, CalendarEntry.event_id.in_(inside), CalendarEntry.club_id.is_(None) & CalendarEntry.event_id.is_(None)))
    if team_id:
        entries = entries.where(or_(CalendarEntry.team_id == team_id, CalendarEntry.team_id.is_(None)))
    for c in db.scalars(entries):
        if mine and c.event_id and user.id not in clashes.audience(db, c):
            continue
        room = db.get(Resource, c.resource_id).name if c.resource_id else c.place
        own = c.created_by == user.id or (roles.get(c.event_id) in MANAGE if c.event_id else user.campus_role == "admin")
        out.append(item(c.kind, c.id, c.title, c.starts_at, c.ends_at, detail=", ".join(x for x in (room, teams.get(c.team_id, "")) if x), link=f"/events/{c.event_id}/calendar" if c.event_id else "", event=events.get(c.event_id), club=clubs.get(c.club_id, ""), own=own)
                   | {"entry": {"id": c.id, "place": c.place, "resource_id": c.resource_id, "club_id": c.club_id, "event_id": c.event_id, "team_id": c.team_id}})
    # Deadlines are a moment, shown as the half hour before it.
    point = lambda kind, row, title, at, link, e: out.append(item(kind, row.id, title, at - timedelta(minutes=30), at, detail=e.name if e else "", link=link, event=e))
    if not team_id:
        for p in db.scalars(select(Paper).where(Paper.event_id.in_(office), Paper.status != "approved", Paper.needed_by > a, Paper.needed_by <= b)):
            if not mine or p.owner_id == user.id:
                point("deadline", p, f"Needed: {p.title}", p.needed_by, f"/papers/{p.id}", events[p.event_id])
        for p in db.scalars(select(Permission).where(Permission.event_id.in_(inside), Permission.status == "waiting", Permission.needed_by > a, Permission.needed_by <= b)):
            if not mine or user.id in (p.asked_by, p.decider_id):
                point("deadline", p, f"Needed: {p.title}", p.needed_by, f"/events/{p.event_id}/permissions", events[p.event_id])
        for p in db.scalars(select(SponsorDeliverable).where(SponsorDeliverable.event_id.in_(office), SponsorDeliverable.done_at.is_(None), SponsorDeliverable.due_at > a, SponsorDeliverable.due_at <= b)):
            if not mine or p.event_id in placed:
                point("deadline", p, f"Promised to a sponsor: {p.title}", p.due_at, f"/events/{p.event_id}/money", events[p.event_id])
        for c in db.scalars(select(Custody).where(Custody.holder_id == user.id, Custody.returned_at.is_(None), Custody.due_at > a, Custody.due_at <= b)):
            if not event_id and not club_id:
                point("deadline", c, f"Give back {db.get(Resource, c.resource_id).name}", c.due_at, "", None)
    if (event_id or club_id) and not mine:
        booked = select(Booking).where(Booking.event_id.in_(inside), Booking.status.in_(("requested", "confirmed")), *during(Booking))
        if team_id:
            booked = booked.join(Task, Task.id == Booking.task_id).where(Task.team_id == team_id)
        for x in db.scalars(booked):
            out.append(item("booking", x.id, x.resource.name, x.starts_at, x.ends_at, detail=events[x.event_id].name, link=f"/events/{x.event_id}/resources", event=events[x.event_id], note="Not confirmed yet" if x.status == "requested" else ""))
    return sorted(out, key=lambda i: (i["starts_at"], i["title"]))


@router.get("/calendar")
def calendar(user: Me, db: DB, start: datetime, end: datetime, mine: bool = False, club_id: int | None = None, event_id: int | None = None, team_id: int | None = None):
    if end <= start or end - start > LONGEST:
        raise invalid("Ask for up to three months at a time.")
    if club_id:
        get_or_404(db, Club, club_id, "club", institution_id=user.institution_id)
    if event_id:
        e = get_event(db, user, event_id)
        if e.status not in PUBLIC and event_role(db, user, e) == "guest":
            raise not_found("event")
    if team_id:
        get_event(db, user, event_id or 0, *INSIDE)
        get_or_404(db, EventTeam, team_id, "department", event_id=event_id)
    return gather(db, user, start, end, mine=mine, club_id=club_id, event_id=event_id, team_id=team_id)


@router.get("/calendar/clashes")
def all_clashes(user: Me, db: DB, event_id: int | None = None):
    if event_id:
        return clashes.find(db, get_event(db, user, event_id, *MANAGE, "faculty"))
    rows = db.scalars(select(Event).where(Event.institution_id == user.institution_id, Event.status.in_(clashes.ALIVE), Event.ends_at > now()).order_by(Event.starts_at)).all()
    return [c for e in rows if event_role(db, user, e) in (*MANAGE, "faculty") for c in clashes.find(db, e)]


class EntryIn(BaseModel):
    kind: KIND
    title: str = Field(min_length=2, max_length=100)
    place: str = Field("", max_length=100)
    resource_id: int | None = None
    club_id: int | None = None
    event_id: int | None = None
    team_id: int | None = None
    starts_at: datetime
    ends_at: datetime


def _check(db, user: User, body: EntryIn) -> None:
    if body.ends_at <= body.starts_at:
        raise invalid("It has to end after it starts.")
    if body.kind in ("academic", "holiday") and (body.event_id or body.club_id):
        raise invalid("Exams and holidays belong to the whole campus.")
    if body.resource_id:
        get_or_404(db, Resource, body.resource_id, "room", institution_id=user.institution_id)
    if body.event_id:
        e = get_event(db, user, body.event_id, *INSIDE)
        if body.team_id:
            get_or_404(db, EventTeam, body.team_id, "department", event_id=e.id)
        if not runs_team(db, user, e, body.team_id):
            raise forbidden("Only this event's organisers, or the head of that department, can add to its calendar.")
    elif body.team_id:
        raise invalid("Pick the event as well as the department.")
    elif body.club_id:
        need_club(db, user, body.club_id, "lead")
    elif user.campus_role != "admin":
        raise forbidden("Only the campus office can add dates for everyone.")


@router.post("/calendar", status_code=201)
def add_entry(body: EntryIn, user: Me, db: DB, key: Key = None):
    _check(db, user, body)

    def work():
        c = CalendarEntry(institution_id=user.institution_id, created_by=user.id, **body.model_dump())
        db.add(c)
        db.flush()
        _tell(db, c, user, "New")
        return {"id": c.id}

    return once(db, user, key, work)


def _tell(db, c: CalendarEntry, user: User, word: str) -> None:
    if c.event_id and c.starts_at > now():
        e = db.get(Event, c.event_id)
        tell(db, clashes.audience(db, c) - {user.id}, f"{word}: {c.title}", f"{clashes.when(c.starts_at, c.ends_at)}{f', {c.place}' if c.place else ''}. For {e.name}.", link=f"/events/{e.id}/calendar", event_id=e.id)


def _mine(db, user: User, entry_id: int) -> CalendarEntry:
    c = get_or_404(db, CalendarEntry, entry_id, "date", institution_id=user.institution_id)
    if c.event_id:
        e = get_event(db, user, c.event_id, *INSIDE)
        if not runs_team(db, user, e, c.team_id):
            raise forbidden("That one isn't yours to change.")
    elif c.club_id:
        need_club(db, user, c.club_id, "lead")
    elif user.campus_role != "admin":
        raise forbidden("Only the campus office can change this.")
    return c


@router.put("/calendar/{entry_id}")
def change_entry(entry_id: int, body: EntryIn, user: Me, db: DB):
    c = _mine(db, user, entry_id)
    _check(db, user, body)
    moved = (c.starts_at, c.ends_at, c.place) != (body.starts_at, body.ends_at, body.place)
    for k, v in body.model_dump().items():
        setattr(c, k, v)
    if moved:
        c.reminded_at = None
        db.flush()
        _tell(db, c, user, "Moved")
    db.commit()
    return {"ok": True}


@router.delete("/calendar/{entry_id}")
def drop_entry(entry_id: int, user: Me, db: DB):
    c = _mine(db, user, entry_id)
    _tell(db, c, user, "Called off")
    audit(db, "date_removed", "calendar_entry", c.id, c.title, actor_id=user.id, event_id=c.event_id)
    db.delete(c)
    db.commit()
    return {"ok": True}


# ---- other calendars

@router.post("/me/calendar-link")
def feed_link(user: Me, db: DB, fresh: bool = False):
    """An address Google Calendar, Apple Calendar or Outlook can follow. Asking for a fresh one closes the old one."""
    if fresh or not user.feed_key:
        user.feed_key = secrets.token_urlsafe(24)
        db.commit()
    return {"path": f"/calendar/feed/{user.id}/{user.feed_key}.ics"}


@router.get("/calendar/feed/{user_id}/{key}.ics")
def feed(user_id: int, key: str, db: DB):
    user = db.get(User, user_id)
    if user is None or not user.feed_key or not secrets.compare_digest(user.feed_key.encode(), key.encode()):
        raise not_found("calendar")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Cleo//Personal//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Cleo", "REFRESH-INTERVAL;VALUE=DURATION:PT1H"]
    for i in gather(db, user, now() - timedelta(days=30), now() + timedelta(days=180), mine=True):
        lines += ["BEGIN:VEVENT", f"UID:{i['id']}@cleo", f"DTSTAMP:{_ics_dt(now())}", f"DTSTART:{_ics_dt(i['starts_at'])}", f"DTEND:{_ics_dt(i['ends_at'])}", f"SUMMARY:{_ics_escape(i['title'])}",
                  f"DESCRIPTION:{_ics_escape(' '.join(x for x in (i['detail'], i['note'], settings.web_origin + i['link'] if i['link'] else '') if x))}", "END:VEVENT"]
    return Response("\r\n".join([*lines, "END:VCALENDAR", ""]), media_type="text/calendar; charset=utf-8", headers={"Cache-Control": "private, max-age=600"})


def remind(db) -> int:
    """An hour before a meeting or rehearsal, tell the people it's for."""
    rows = db.scalars(select(CalendarEntry).where(CalendarEntry.event_id.is_not(None), CalendarEntry.reminded_at.is_(None), CalendarEntry.starts_at > now(), CalendarEntry.starts_at < now() + timedelta(hours=1))
                      .limit(50).with_for_update(skip_locked=True)).all()
    for c in rows:
        c.reminded_at = now()
        tell(db, clashes.audience(db, c), f"Soon: {c.title}", f"{clashes.when(c.starts_at, c.ends_at)}{f', {c.place}' if c.place else ''}", link=f"/events/{c.event_id}/calendar", event_id=c.event_id)
    return len(rows)
