"""Clubs: members, tasks, recruitment, equipment, contacts, collaboration and handover."""
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import Range

from ..core.db import now
from ..core.errors import conflict, forbidden, invalid, not_found
from ..core.history import INCIDENT_CLOSED, TASK_DONE, audit
from ..core.permissions import PUBLIC, RANK, club_role, need_club
from ..core.security import DB, Me
from ..models import (
    Announcement,
    Application,
    Assignment,
    Booking,
    Club,
    ClubMembership,
    ClubTask,
    CollabRequest,
    Committee,
    CommitteeRole,
    Contact,
    Custody,
    Event,
    EventClub,
    EventReport,
    Expense,
    Handover,
    HandoverItem,
    Incident,
    Paper,
    RecruitmentDrive,
    Resource,
    Runbook,
    SponsorDeliverable,
    Sponsorship,
    Task,
    User,
)
from ..services import bookings, kit
from ..services.notify import tell
from .identity import Handle, Site, _throttle, profile_out

router = APIRouter(prefix="/clubs", tags=["clubs"])
Role = Literal["president", "lead", "member"]


def get_or_404(db, model, row_id: int, what: str, **match):
    row = db.get(model, row_id)
    if row is None or any(getattr(row, k) != v for k, v in match.items()):
        raise not_found(what)
    return row


def names(db, ids) -> dict[int, str]:
    return dict(db.execute(select(User.id, User.name).where(User.id.in_({i for i in ids if i}))).all())


# ---- the club itself

@router.get("")
def list_clubs(user: Me, db: DB):
    """Every club on campus, with what someone choosing one wants to know. One query per fact, not per club."""
    counts = dict(db.execute(select(ClubMembership.club_id, func.count()).where(
        ClubMembership.status == "active").group_by(ClubMembership.club_id)).all())
    hiring = set(db.scalars(select(RecruitmentDrive.club_id).where(
        RecruitmentDrive.is_open, RecruitmentDrive.closes_at > now())))
    mine = dict(db.execute(select(ClubMembership.club_id, ClubMembership.role).where(
        ClubMembership.user_id == user.id, ClubMembership.status == "active")).all())
    heads: dict[int, dict] = {}
    for club_id, person in db.execute(select(ClubMembership.club_id, User).join(User, User.id == ClubMembership.user_id).where(
            ClubMembership.role == "president", ClubMembership.status == "active").order_by(ClubMembership.id)):
        heads.setdefault(club_id, {"id": person.id, "name": person.name})
    ran: dict[int, int] = defaultdict(int)
    coming: dict[int, dict] = {}
    for club_id, e in db.execute(select(EventClub.club_id, Event).join(Event, Event.id == EventClub.event_id).where(
            EventClub.status == "active", Event.status.in_(PUBLIC)).order_by(Event.starts_at)):
        if e.status == "closed":
            ran[club_id] += 1
        elif e.ends_at > now():
            coming.setdefault(club_id, {"id": e.id, "name": e.name, "status": e.status, "starts_at": e.starts_at})
    return [{"id": c.id, "name": c.name, "tagline": c.tagline, "colour": c.colour, "meets": c.meets,
             "members": counts.get(c.id, 0), "recruiting": c.id in hiring, "my_role": mine.get(c.id),
             "president": heads.get(c.id), "next_event": coming.get(c.id), "events_run": ran[c.id]}
            for c in db.scalars(select(Club).where(Club.institution_id == user.institution_id).order_by(Club.name))]


class NewClub(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    tagline: str = Field("", max_length=140)
    colour: Literal["cyan", "yellow", "pink", "purple", "orange"] = "cyan"
    about: str = Field("", max_length=1000)
    meets: str = Field("", max_length=140)


class ClubFace(BaseModel):
    """What the whole campus sees about a club."""

    tagline: str = Field("", max_length=140)
    about: str = Field("", max_length=1000)
    meets: str = Field("", max_length=140)
    handles: dict[Site, Handle] | None = None


@router.post("", status_code=201)
def create_club(body: NewClub, user: Me, db: DB):
    if db.scalar(select(Club.id).where(func.lower(Club.name) == body.name.strip().lower())):
        raise conflict("name_taken", "There's already a club with that name.")
    club = Club(institution_id=user.institution_id, **body.model_dump())
    db.add(club)
    db.flush()
    db.add(ClubMembership(club_id=club.id, user_id=user.id, role="president"))
    year = now().year
    db.add(Committee(club_id=club.id, label=f"{year}-{(year + 1) % 100:02}", starts_on=now().date(), roles=[
        CommitteeRole(title="President", user_id=user.id)]))
    audit(db, "club_created", "club", club.id, club.name, actor_id=user.id, club_id=club.id)
    db.commit()
    return {"id": club.id}


@router.patch("/{club_id}")
def edit_club(club_id: int, body: ClubFace, user: Me, db: DB):
    club = need_club(db, user, club_id, "lead")
    club.tagline, club.about, club.meets = body.tagline, body.about, body.meets
    if body.handles is not None:
        club.handles = {k: v for k, v in body.handles.items() if v}
    audit(db, "club_edited", "club", club_id, club.name, actor_id=user.id, club_id=club_id)
    db.commit()
    return {"ok": True}


class Question(BaseModel):
    question: str = Field(min_length=3, max_length=500)


@router.post("/{club_id}/ask", status_code=201)
def ask_club(club_id: int, body: Question, user: Me, db: DB):
    """A way to reach a club without knowing anyone in it. Its leads get the question and the asker's email."""
    club = get_or_404(db, Club, club_id, "club", institution_id=user.institution_id)
    _throttle(f"ask:{user.id}", limit=5, seconds=600)
    leads = db.scalars(select(ClubMembership.user_id).where(
        ClubMembership.club_id == club_id, ClubMembership.status == "active", ClubMembership.role != "member")).all()
    if not leads:
        raise conflict("nobody_there", "Nobody runs this club right now. Try the campus office.")
    tell(db, leads, f"{user.name} asks {club.name}", f"{body.question}\n\nReply to {user.email}", link=f"/clubs/{club_id}")
    db.commit()
    return {"ok": True}


@router.get("/{club_id}")
def club_detail(club_id: int, user: Me, db: DB):
    club = get_or_404(db, Club, club_id, "club", institution_id=user.institution_id)
    role = club_role(db, user, club_id) or ("president" if user.campus_role == "admin" else None)
    out = {
        "id": club.id, "name": club.name, "tagline": club.tagline, "colour": club.colour, "my_role": role,
        "about": club.about, "meets": club.meets, "handles": club.handles,
        "member_count": db.scalar(select(func.count()).select_from(ClubMembership).where(
            ClubMembership.club_id == club_id, ClubMembership.status == "active")),
        "runs_it": [{"user_id": m.user_id, "name": m.user.name, "role": m.role} for m in db.scalars(
            select(ClubMembership).where(ClubMembership.club_id == club_id, ClubMembership.status == "active",
                                         ClubMembership.role != "member").order_by(ClubMembership.role.desc(), ClubMembership.id))],
        "announcements": [{"id": a.id, "title": a.title, "body": a.body, "created_at": a.created_at,
                           "author": db.get(User, a.author_id).name, "is_public": a.is_public}
                          for a in db.scalars(select(Announcement).where(Announcement.club_id == club_id).order_by(
                              Announcement.id.desc()).limit(20)) if role or a.is_public],
        "drives": [drive_out(d) for d in db.scalars(select(RecruitmentDrive).where(
            RecruitmentDrive.club_id == club_id).order_by(RecruitmentDrive.id.desc()))
            if role in ("president", "lead") or (d.is_open and d.closes_at > now())],
        "events": [{"id": e.id, "name": e.name, "status": e.status, "starts_at": e.starts_at}
                   for e in db.scalars(select(Event).join(EventClub, EventClub.event_id == Event.id).where(
                       EventClub.club_id == club_id, EventClub.status == "active").order_by(Event.starts_at.desc()))
                   if role or e.status not in ("draft", "proposed", "cancelled")],
    }
    if role is None:
        return out  # outsiders see the public face only
    current = db.scalar(select(Committee).where(Committee.club_id == club_id, Committee.is_current))
    members = db.scalars(select(ClubMembership).where(
        ClubMembership.club_id == club_id, ClubMembership.status == "active")).all()
    who = names(db, [r.user_id for r in current.roles] if current else [])
    out |= {
        "members": sorted(({"id": m.id, "user_id": m.user_id, "name": m.user.name, "role": m.role} for m in members),
                          key=lambda m: (-RANK[m["role"]], m["name"])),
        "committee": {"label": current.label, "roles": [
            {"id": r.id, "title": r.title, "responsibilities": r.responsibilities, "name": who[r.user_id]}
            for r in current.roles]} if current else None,
        "tasks": [club_task_out(db, t) for t in db.scalars(select(ClubTask).where(
            ClubTask.club_id == club_id).order_by(ClubTask.due_at.nulls_last(), ClubTask.id))],
    }
    return out


class NewMember(BaseModel):
    user_id: int
    role: Role = "member"


@router.post("/{club_id}/members", status_code=201)
def add_member(club_id: int, body: NewMember, user: Me, db: DB):
    club = need_club(db, user, club_id, "president" if body.role != "member" else "lead")
    get_or_404(db, User, body.user_id, "person", institution_id=user.institution_id)
    add_to_club(db, club_id, body.user_id, body.role)
    audit(db, "member_added", "club", club_id, f"User {body.user_id} as {body.role}", actor_id=user.id, club_id=club_id)
    tell(db, [body.user_id], f"Welcome to {club.name}!", link=f"/clubs/{club_id}")
    db.commit()
    return {"ok": True}


def add_to_club(db, club_id: int, user_id: int, role: str) -> None:
    """People who left keep their row, so coming back reopens it."""
    old = db.scalar(select(ClubMembership).where(ClubMembership.club_id == club_id, ClubMembership.user_id == user_id))
    if old and old.status == "active":
        raise conflict("already_member", "They're already in this club.")
    if old:
        old.status, old.role = "active", role
    else:
        db.add(ClubMembership(club_id=club_id, user_id=user_id, role=role))


class MemberChange(BaseModel):
    role: Role | None = None
    leave: bool = False


@router.patch("/{club_id}/members/{member_id}")
def change_member(club_id: int, member_id: int, body: MemberChange, user: Me, db: DB):
    m = get_or_404(db, ClubMembership, member_id, "member", club_id=club_id)
    if not (body.leave and m.user_id == user.id):
        need_club(db, user, club_id, "president")
    # Lock every president row so two of them can't step down at the same moment.
    presidents = db.scalars(select(ClubMembership).where(
        ClubMembership.club_id == club_id, ClubMembership.role == "president",
        ClubMembership.status == "active").with_for_update()).all()
    if m.role == "president" and len(presidents) == 1 and (body.leave or body.role not in (None, "president")):
        raise conflict("last_president", "A club needs a president. Hand over to someone first.")
    if body.leave:
        m.status = "left"
    elif body.role:
        m.role = body.role
    audit(db, "member_left" if body.leave else "member_role", "club", club_id,
          f"User {m.user_id}: {'left' if body.leave else body.role}", actor_id=user.id, club_id=club_id)
    db.commit()
    return {"ok": True}


@router.get("/{club_id}/members/{member_id}/profile")
def member_profile(club_id: int, member_id: int, user: Me, db: DB):
    need_club(db, user, club_id, "lead")
    m = get_or_404(db, ClubMembership, member_id, "member", club_id=club_id)
    return {"name": m.user.name, "user_id": m.user_id, **profile_out(m.user)}


class NewCommitteeRole(BaseModel):
    title: str = Field(min_length=2, max_length=60)
    responsibilities: str = Field("", max_length=500)
    department: str = Field("", max_length=60)
    reports_to_id: int | None = None
    user_id: int


@router.post("/{club_id}/committee", status_code=201)
def add_committee_role(club_id: int, body: NewCommitteeRole, user: Me, db: DB):
    need_club(db, user, club_id, "president")
    current = db.scalar(select(Committee).where(Committee.club_id == club_id, Committee.is_current))
    if not db.scalar(select(ClubMembership.id).where(
            ClubMembership.club_id == club_id, ClubMembership.user_id == body.user_id, ClubMembership.status == "active")):
        raise invalid("They need to be a club member first.")
    if body.reports_to_id:
        get_or_404(db, CommitteeRole, body.reports_to_id, "place", committee_id=current.id)
    current.roles.append(CommitteeRole(**body.model_dump()))
    db.commit()
    return {"ok": True}


class NewAnnouncement(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    body: str = Field(max_length=2000)
    needs_ack: bool = False
    is_public: bool = False
    event_id: int | None = None  # the event it's about


@router.post("/{club_id}/announcements", status_code=201)
def announce(club_id: int, body: NewAnnouncement, user: Me, db: DB):
    club = need_club(db, user, club_id, "lead")
    if body.event_id and not db.get(EventClub, (body.event_id, club_id)):
        raise not_found("event")
    db.add(Announcement(club_id=club_id, author_id=user.id, **body.model_dump()))
    members = db.scalars(select(ClubMembership.user_id).where(
        ClubMembership.club_id == club_id, ClubMembership.status == "active", ClubMembership.user_id != user.id))
    tell(db, members, f"{club.name}: {body.title}", body.body, link=f"/clubs/{club_id}", needs_ack=body.needs_ack)
    db.commit()
    return {"ok": True}


# ---- everyday tasks

def club_task_out(db, t: ClubTask) -> dict:
    who = db.get(User, t.assignee_id) if t.assignee_id else None
    return {"id": t.id, "title": t.title, "status": t.status, "due_at": t.due_at,
            "assignee": {"id": who.id, "name": who.name} if who else None}


class ClubTaskIn(BaseModel):
    title: str | None = Field(None, min_length=2, max_length=120)
    status: Literal["todo", "doing", "done"] | None = None
    assignee_id: int | None = None
    due_at: datetime | None = None


@router.post("/{club_id}/tasks", status_code=201)
def add_club_task(club_id: int, body: ClubTaskIn, user: Me, db: DB):
    need_club(db, user, club_id, "member")
    if not body.title:
        raise invalid("Give the task a name.")
    t = ClubTask(club_id=club_id, title=body.title, status=body.status or "todo", assignee_id=body.assignee_id,
                 due_at=body.due_at)
    db.add(t)
    db.commit()
    return club_task_out(db, t)


@router.patch("/{club_id}/tasks/{task_id}")
def change_club_task(club_id: int, task_id: int, body: ClubTaskIn, user: Me, db: DB):
    need_club(db, user, club_id, "member")
    t = get_or_404(db, ClubTask, task_id, "task", club_id=club_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(t, k, v)
    db.commit()
    return club_task_out(db, t)


# ---- recruitment

def drive_out(d: RecruitmentDrive) -> dict:
    return {"id": d.id, "title": d.title, "description": d.description, "questions": d.questions,
            "closes_at": d.closes_at, "is_open": d.is_open and d.closes_at > now()}


class NewDrive(BaseModel):
    title: str = Field(min_length=2, max_length=100)
    description: str = Field("", max_length=1000)
    questions: list[str] = Field([], max_length=8)
    closes_at: datetime


@router.post("/{club_id}/drives", status_code=201)
def open_drive(club_id: int, body: NewDrive, user: Me, db: DB):
    need_club(db, user, club_id, "lead")
    if body.closes_at <= now():
        raise invalid("The closing time has already passed.")
    d = RecruitmentDrive(club_id=club_id, **body.model_dump())
    db.add(d)
    db.commit()
    return drive_out(d)


class Apply(BaseModel):
    answers: list[str] = Field([], max_length=8)


@router.post("/{club_id}/drives/{drive_id}/apply", status_code=201)
def apply(club_id: int, drive_id: int, body: Apply, user: Me, db: DB):
    d = get_or_404(db, RecruitmentDrive, drive_id, "drive", club_id=club_id)
    if not d.is_open or d.closes_at <= now():
        raise conflict("closed", "Applications have closed.")
    if club_role(db, user, club_id):
        raise conflict("already_member", "You're already in this club.")
    if len(body.answers) != len(d.questions) or any(not a.strip() or len(a) > 1000 for a in body.answers):
        raise invalid("Answer every question in under 1000 characters.")
    db.add(Application(drive_id=drive_id, user_id=user.id, answers=body.answers))
    db.flush()
    tell(db, bookings.club_leads(db, club_id), f"{user.name} applied to {d.title}", link=f"/clubs/{club_id}/recruitment")
    db.commit()
    return {"ok": True}


@router.get("/{club_id}/drives/{drive_id}/applications")
def applications(club_id: int, drive_id: int, user: Me, db: DB):
    need_club(db, user, club_id, "lead")
    get_or_404(db, RecruitmentDrive, drive_id, "drive", club_id=club_id)
    rows = db.scalars(select(Application).where(Application.drive_id == drive_id).order_by(Application.id)).all()
    who = names(db, [a.interviewer_id for a in rows])
    return [{"id": a.id, "name": a.user.name, "answers": a.answers, "status": a.status, "notes": a.notes,
             "interviewer": who.get(a.interviewer_id),
             "interview_at": a.interview_slot.lower if a.interview_slot else None} for a in rows]


class Decide(BaseModel):
    status: Literal["shortlisted", "interview", "accepted", "rejected"]
    interview_at: datetime | None = None
    interviewer_id: int | None = None
    notes: str = Field("", max_length=1000)


@router.post("/{club_id}/applications/{application_id}/decide")
def decide_application(club_id: int, application_id: int, body: Decide, user: Me, db: DB):
    club = need_club(db, user, club_id, "lead")
    a = db.get(Application, application_id, with_for_update=True)
    if a is None or db.get(RecruitmentDrive, a.drive_id).club_id != club_id:
        raise not_found("application")
    if a.status in ("accepted", "rejected"):
        raise conflict("already_decided", f"This application was already {a.status}.")
    if body.status == "interview":
        if not body.interview_at or body.interview_at < now():
            raise invalid("Pick an interview time in the future.")
        a.interviewer_id = body.interviewer_id or user.id
        a.interview_slot = Range(body.interview_at, body.interview_at + timedelta(minutes=20))
    a.status = body.status
    a.notes = body.notes or a.notes
    if body.status == "accepted":
        add_to_club(db, club_id, a.user_id, "member")
    news = {"shortlisted": "You've been shortlisted", "interview": "You have an interview",
            "accepted": "You're in!", "rejected": "Thanks for applying. It's a no this time"}[body.status]
    tell(db, [a.user_id], f"{club.name}: {news}", link=f"/clubs/{club_id}", needs_ack=body.status == "interview")
    db.commit()
    return {"ok": True}


# ---- equipment and custody

@router.get("/{club_id}/assets")
def assets(club_id: int, user: Me, db: DB):
    need_club(db, user, club_id, "member")
    rows = db.scalars(select(Resource).where(Resource.owner_club_id == club_id).order_by(Resource.name)).all()
    held = {c.resource_id: c for c in db.scalars(select(Custody).where(
        Custody.resource_id.in_([r.id for r in rows]), Custody.returned_at.is_(None)))}
    who = names(db, [c.holder_id for c in held.values()])
    asked = db.scalars(select(Booking).join(Resource).where(
        Resource.owner_club_id == club_id, Booking.status == "requested").order_by(Booking.starts_at)).all()
    return {
        "assets": [{"id": r.id, "name": r.name, "category": r.category, "status": r.status, "location": r.location,
                    "tag": kit.tag(r), "condition": r.condition, "check_due": kit.check_due(r),
                    "custody": {"holder": who[held[r.id].holder_id], "due_at": held[r.id].due_at,
                                "overdue": held[r.id].due_at < now()} if r.id in held else None} for r in rows],
        "requests": [{"id": b.id, "resource": b.resource.name, "event": db.get(Event, b.event_id).name,
                      "starts_at": b.starts_at, "ends_at": b.ends_at} for b in asked],
    }


class NewAsset(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    category: str = Field(min_length=2, max_length=40)
    location: str = Field("", max_length=80)
    serial: str = Field("", max_length=60)
    value: int = Field(0, ge=0, le=10_000_000)
    check_every: int = Field(0, ge=0, le=1000)


@router.post("/{club_id}/assets", status_code=201)
def add_asset(club_id: int, body: NewAsset, user: Me, db: DB):
    need_club(db, user, club_id, "lead")
    r = Resource(institution_id=user.institution_id, owner_club_id=club_id, kind="equipment", checked_at=now(), **body.model_dump())
    db.add(r)
    db.flush()
    kit.note(db, r, "added", by=user.id)
    db.commit()
    return {"id": r.id}


class TakeAsset(BaseModel):
    holder_id: int
    due_at: datetime
    event_id: int | None = None


@router.post("/{club_id}/assets/{asset_id}/take", status_code=201)
def take_asset(club_id: int, asset_id: int, body: TakeAsset, user: Me, db: DB):
    need_club(db, user, club_id, "lead")
    r = get_or_404(db, Resource, asset_id, "item", owner_club_id=club_id)
    db.refresh(r, with_for_update=True)
    who = get_or_404(db, User, body.holder_id, "person", institution_id=user.institution_id)
    if body.event_id:
        get_or_404(db, Event, body.event_id, "event", institution_id=user.institution_id)
    if db.scalar(select(Custody.id).where(Custody.resource_id == asset_id, Custody.returned_at.is_(None))):
        raise conflict("already_out", f"{r.name} is already with someone.")
    if r.status != "ok":
        raise conflict("out_of_service", f"{r.name} isn't working, so it can't go out.")
    if body.due_at <= now():
        raise invalid("Pick a time to bring it back that hasn't passed.")
    if other := kit.promised(db, r, now(), body.due_at, body.event_id):
        raise conflict("promised", f"{other.name} has booked {r.name} before then. Ask for it back sooner.")
    db.add(Custody(resource_id=asset_id, holder_id=body.holder_id, due_at=body.due_at, event_id=body.event_id))
    kit.note(db, r, "out", f"To {who.name}", by=user.id, event_id=body.event_id)
    tell(db, [body.holder_id], f"You have {r.name}", "Please bring it back on time.", needs_ack=True)
    db.commit()
    return {"ok": True}


class ReturnAsset(BaseModel):
    condition_note: str = Field("", max_length=300)
    works: bool = True


@router.post("/{club_id}/assets/{asset_id}/return")
def return_asset(club_id: int, asset_id: int, body: ReturnAsset, user: Me, db: DB):
    need_club(db, user, club_id, "lead")
    r = get_or_404(db, Resource, asset_id, "item", owner_club_id=club_id)
    db.refresh(r, with_for_update=True)
    c = db.scalar(select(Custody).where(Custody.resource_id == asset_id, Custody.returned_at.is_(None)))
    if c is None and r.status == "ok" and body.works:
        raise conflict("not_out", f"{r.name} isn't with anyone.")
    if c:
        c.returned_at, c.condition_note = now(), body.condition_note
        kit.note(db, r, "back", f"From {db.get(User, c.holder_id).name}" + (f". {body.condition_note}" if body.condition_note else ""), by=user.id, event_id=c.event_id)
    was = r.status
    if body.works and was != "ok":
        kit.report(db, r, "repaired", "" if c else body.condition_note, by=user)
    elif not body.works and was == "ok":
        kit.report(db, r, "damaged", body.condition_note, by=user)
    db.commit()
    return {"ok": True}


# ---- contacts

class ContactIn(BaseModel):
    kind: Literal["vendor", "sponsor"]
    name: str = Field(min_length=2, max_length=80)
    reach: str = Field("", max_length=120)
    notes: str = Field("", max_length=1000)
    shared: bool = False


@router.get("/{club_id}/contacts")
def contacts(club_id: int, user: Me, db: DB):
    """Your club's contacts, plus the ones other clubs chose to share (without their private notes)."""
    need_club(db, user, club_id, "lead")
    rows = db.scalars(select(Contact).join(Club).where(
        Club.institution_id == user.institution_id, or_(Contact.club_id == club_id, Contact.shared)).order_by(Contact.name))
    return [{"id": c.id, "kind": c.kind, "name": c.name, "reach": c.reach, "shared": c.shared,
             "mine": c.club_id == club_id, "notes": c.notes if c.club_id == club_id else "",
             "club": db.get(Club, c.club_id).name} for c in rows]


@router.post("/{club_id}/contacts", status_code=201)
def add_contact(club_id: int, body: ContactIn, user: Me, db: DB):
    need_club(db, user, club_id, "lead")
    c = Contact(club_id=club_id, **body.model_dump())
    db.add(c)
    db.commit()
    return {"id": c.id}


@router.post("/{club_id}/contacts/{contact_id}/share")
def share_contact(club_id: int, contact_id: int, shared: bool, user: Me, db: DB):
    need_club(db, user, club_id, "lead")
    get_or_404(db, Contact, contact_id, "contact", club_id=club_id).shared = shared
    db.commit()
    return {"ok": True}


# ---- working with other clubs

class NewCollab(BaseModel):
    to_club_id: int
    kind: Literal["cohost", "volunteers", "resource"]
    event_id: int | None = None
    message: str = Field(min_length=5, max_length=500)


@router.get("/{club_id}/collabs")
def collabs(club_id: int, user: Me, db: DB):
    need_club(db, user, club_id, "lead")
    rows = db.scalars(select(CollabRequest).where(
        or_(CollabRequest.from_club_id == club_id, CollabRequest.to_club_id == club_id)).order_by(CollabRequest.id.desc()))
    clubs = dict(db.execute(select(Club.id, Club.name)).all())
    return {
        "requests": [{"id": c.id, "from": clubs[c.from_club_id], "to": clubs[c.to_club_id], "kind": c.kind,
                      "message": c.message, "status": c.status, "incoming": c.to_club_id == club_id,
                      "event": db.get(Event, c.event_id).name if c.event_id else None} for c in rows],
        "ideas": collab_ideas(db, club_id),
    }


def collab_ideas(db, club_id: int) -> list[dict]:
    """Suggests clubs that own a kind of equipment this one has booked but doesn't own, or that it worked with."""
    mine = set(db.scalars(select(Resource.category).where(Resource.owner_club_id == club_id)))
    used = set(db.scalars(select(Resource.category).join(Booking).join(Event, Event.id == Booking.event_id).where(
        Event.club_id == club_id, Resource.kind == "equipment")))
    ideas: dict[int, list[str]] = {}
    for owner, category in db.execute(select(Resource.owner_club_id, Resource.category).where(
            Resource.owner_club_id.is_not(None), Resource.owner_club_id != club_id).distinct()):
        if category in used - mine:
            ideas.setdefault(owner, []).append(f"Has {category.replace('_', ' ')}, which you keep borrowing")
    together = select(EventClub.event_id).where(EventClub.club_id == club_id)
    for other, count in db.execute(select(EventClub.club_id, func.count()).where(
            EventClub.event_id.in_(together), EventClub.club_id != club_id).group_by(EventClub.club_id)):
        ideas.setdefault(other, []).append(f"You've run {count} event{'s' if count > 1 else ''} together")
    return [{"club_id": i, "name": db.get(Club, i).name, "reasons": r}
            for i, r in sorted(ideas.items(), key=lambda x: -len(x[1]))]


@router.post("/{club_id}/collabs", status_code=201)
def ask_collab(club_id: int, body: NewCollab, user: Me, db: DB):
    club = need_club(db, user, club_id, "lead")
    if body.to_club_id == club_id:
        raise invalid("Pick another club.")
    get_or_404(db, Club, body.to_club_id, "club", institution_id=user.institution_id)
    if body.kind != "resource" and not body.event_id:
        raise invalid("Pick the event you want help with.")
    if body.event_id:
        get_or_404(db, Event, body.event_id, "event", club_id=club_id)
    if db.scalar(select(CollabRequest.id).where(
            CollabRequest.from_club_id == club_id, CollabRequest.to_club_id == body.to_club_id,
            CollabRequest.kind == body.kind, CollabRequest.event_id == body.event_id, CollabRequest.status == "open")):
        raise conflict("already_asked", "You've already asked them. They haven't answered yet.")
    db.add(CollabRequest(from_club_id=club_id, created_by=user.id, **body.model_dump()))
    tell(db, bookings.club_leads(db, body.to_club_id), f"{club.name} wants to work with you", body.message,
         link=f"/clubs/{body.to_club_id}/network", needs_ack=True)
    db.commit()
    return {"ok": True}


@router.post("/{club_id}/collabs/{request_id}/answer")
def answer_collab(club_id: int, request_id: int, accept: bool, user: Me, db: DB):
    club = need_club(db, user, club_id, "lead")
    c = db.get(CollabRequest, request_id, with_for_update=True)
    if c is None or c.to_club_id != club_id:
        raise not_found("request")
    if c.status != "open":
        raise conflict("already_decided", f"This was already {c.status}.")
    c.status = "accepted" if accept else "declined"
    if accept and c.event_id and c.kind in ("cohost", "volunteers"):
        # Co-hosts may edit the plan. Lending volunteers only makes members askable.
        link = db.get(EventClub, (c.event_id, club_id))
        if link:
            link.status, link.can_edit = "active", c.kind == "cohost"
        else:
            db.add(EventClub(event_id=c.event_id, club_id=club_id, can_edit=c.kind == "cohost"))
        audit(db, "club_access_granted", "event", c.event_id, f"{club.name} joined as {c.kind}", actor_id=user.id,
              event_id=c.event_id, club_id=club_id)
    tell(db, [c.created_by], f"{club.name} said {'yes' if accept else 'no'}", c.message,
         link=f"/clubs/{c.from_club_id}/network")
    db.commit()
    return {"ok": True}


# ---- analytics

@router.get("/{club_id}/insights")
def insights(club_id: int, user: Me, db: DB):
    need_club(db, user, club_id, "lead")
    events = db.scalars(select(Event).where(Event.club_id == club_id, Event.status != "draft").order_by(Event.starts_at)).all()
    rows = []
    for e in events:
        tasks = db.scalars(select(Task).where(Task.event_id == e.id, Task.kind == "task", Task.status != "cancelled")).all()
        done = [t for t in tasks if t.status == "completed"]
        on_time = [t for t in done if t.completed_at and t.completed_at <= t.ends_at]
        rows.append({
            "id": e.id, "name": e.name, "starts_at": e.starts_at, "status": e.status, "tasks": len(tasks),
            "done": len(done), "on_time": len(on_time),
            "problems": db.scalar(select(func.count()).select_from(Incident).where(
                Incident.event_id == e.id, Incident.status != "duplicate")),
        })
    hours = db.execute(
        select(User.name, func.sum(func.extract("epoch", Assignment.ends_at - Assignment.starts_at)) / 3600)
        .select_from(Assignment).join(User, User.id == Assignment.user_id).join(Task, Task.id == Assignment.task_id)
        .join(Event, Event.id == Task.event_id)
        .where(Event.club_id == club_id, Assignment.status.in_(("accepted", "active", "completed")))
        .group_by(User.name).order_by(func.sum(Assignment.ends_at - Assignment.starts_at).desc()).limit(10)).all()
    answers = dict(db.execute(
        select(Assignment.status, func.count()).join(Task, Task.id == Assignment.task_id)
        .join(Event, Event.id == Task.event_id).where(Event.club_id == club_id).group_by(Assignment.status)).all())
    return {"events": rows, "hours": [{"name": n, "hours": round(float(h), 1)} for n, h in hours], "answers": answers}


# ---- handover

class NewHandover(BaseModel):
    incoming_president_id: int
    label: str = Field(min_length=4, max_length=20)


def handover_out(db, h: Handover) -> dict:
    return {"id": h.id, "label": h.label, "status": h.status, "created_at": h.created_at,
            "incoming": {"id": h.incoming_president_id, "name": db.get(User, h.incoming_president_id).name},
            "items": [{"id": i.id, "kind": i.kind, "title": i.title, "detail": i.detail,
                       "acknowledged_at": i.acknowledged_at} for i in h.items]}


@router.get("/{club_id}/handovers")
def handovers(club_id: int, user: Me, db: DB):
    need_club(db, user, club_id, "member")
    return [handover_out(db, h) for h in db.scalars(select(Handover).where(
        Handover.club_id == club_id).order_by(Handover.id.desc()))]


@router.post("/{club_id}/handovers", status_code=201)
def start_handover(club_id: int, body: NewHandover, user: Me, db: DB):
    """Gathers what the next committee needs from records that already exist, so nothing depends on memory."""
    club = need_club(db, user, club_id, "president")
    if not db.scalar(select(ClubMembership.id).where(
            ClubMembership.club_id == club_id, ClubMembership.user_id == body.incoming_president_id,
            ClubMembership.status == "active")) or body.incoming_president_id == user.id:
        raise invalid("The next president has to be another member of the club.")
    if db.scalar(select(Handover.id).where(Handover.club_id == club_id, Handover.status == "open")):
        raise conflict("handover_open", "There's already a handover in progress.")
    items: list[HandoverItem] = []

    def add(kind: str, title: str, detail: str = "") -> None:
        items.append(HandoverItem(kind=kind, title=title, detail=detail))

    current = db.scalar(select(Committee).where(Committee.club_id == club_id, Committee.is_current))
    who = names(db, [r.user_id for r in current.roles]) if current else {}
    for r in current.roles if current else []:
        add("role", f"{r.title}, held by {who[r.user_id]}", r.responsibilities)
    for t in db.scalars(select(ClubTask).where(ClubTask.club_id == club_id, ClubTask.status != "done")):
        add("task", t.title, f"Due {t.due_at:%d %b %Y}" if t.due_at else "No due date")
    for t, e in db.execute(select(Task, Event).join(Event, Event.id == Task.event_id).where(
            Event.club_id == club_id, Event.status.not_in(("closed", "cancelled")), Task.status.not_in(TASK_DONE))):
        add("task", t.title, f"For {e.name}")
    for i, e in db.execute(select(Incident, Event).join(Event, Event.id == Incident.event_id).where(
            Event.club_id == club_id, Incident.status.not_in(INCIDENT_CLOSED))):
        add("task", f"Unresolved: {i.title}", f"From {e.name}")
    for c, r in db.execute(select(Custody, Resource).join(Resource).where(
            Resource.owner_club_id == club_id, Custody.returned_at.is_(None))):
        add("custody", f"{r.name} is with {db.get(User, c.holder_id).name}", f"Due back {c.due_at:%d %b %Y}")
    for c in db.scalars(select(Contact).where(Contact.club_id == club_id)):
        add("contact", f"{c.name} ({c.kind})", c.notes)
    for r in db.scalars(select(Runbook).where(Runbook.club_id == club_id)):
        add("runbook", r.title, r.content.get("lessons", ""))
    # Money and promises outlive a committee, and so do the letters and reports the next one will want to copy.
    for x, e in db.execute(select(Expense, Event).join(Event, Event.id == Expense.event_id).where(Event.club_id == club_id, or_(Expense.status == "waiting", (Expense.status == "approved") & Expense.pay_back))):
        add("task", f"{'Answer the bill' if x.status == 'waiting' else 'Pay back'}: {x.what}, ₹{x.amount:,}", f"To {db.get(User, x.by_id).name}, for {e.name}")
    for s, e in db.execute(select(Sponsorship, Event).join(Event, Event.id == Sponsorship.event_id).where(Event.club_id == club_id, Sponsorship.status == "agreed", Sponsorship.paid < Sponsorship.amount)):
        add("task", f"{s.contact.name} still owes ₹{s.amount - s.paid:,}", f"For {e.name}")
    for p, e in db.execute(select(SponsorDeliverable, Event).join(Event, Event.id == SponsorDeliverable.event_id).where(Event.club_id == club_id, SponsorDeliverable.done_at.is_(None))):
        add("task", f"Promised to a sponsor: {p.title}", f"For {e.name}, by {p.due_at:%d %b %Y}")
    letters = dict(db.execute(select(Paper.event_id, func.count()).join(Event, Event.id == Paper.event_id).where(Event.club_id == club_id, Paper.status == "approved").group_by(Paper.event_id)).all())
    reports = dict(db.execute(select(EventReport.event_id, EventReport.status).join(Event, Event.id == EventReport.event_id).where(Event.club_id == club_id)).all())
    for e in db.scalars(select(Event).where(Event.id.in_({*letters, *reports})).order_by(Event.starts_at)):
        add("runbook", f"{e.name}: its papers", ". ".join(filter(None, [f"{letters[e.id]} approved letters under Plan, Permissions" if e.id in letters else "", f"Final report, {reports[e.id]}, under After" if e.id in reports else ""])))
    h = Handover(club_id=club_id, items=items, **body.model_dump())
    db.add(h)
    tell(db, [body.incoming_president_id], f"{club.name} is being handed to you", "Go through each item and tick it off.",
         link=f"/clubs/{club_id}/handover", needs_ack=True)
    db.commit()
    return handover_out(db, h)


class NoteIn(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    detail: str = Field("", max_length=2000)


@router.post("/{club_id}/handovers/{handover_id}/notes", status_code=201)
def add_note(club_id: int, handover_id: int, body: NoteIn, user: Me, db: DB):
    need_club(db, user, club_id, "lead")
    h = get_or_404(db, Handover, handover_id, "handover", club_id=club_id, status="open")
    h.items.append(HandoverItem(kind="note", **body.model_dump()))
    db.commit()
    return handover_out(db, h)


@router.post("/{club_id}/handovers/{handover_id}/items/{item_id}/ack")
def ack_item(club_id: int, handover_id: int, item_id: int, user: Me, db: DB):
    h = get_or_404(db, Handover, handover_id, "handover", club_id=club_id, status="open")
    if user.id != h.incoming_president_id:
        raise forbidden("The next president ticks these off.")
    item = get_or_404(db, HandoverItem, item_id, "item", handover_id=handover_id)
    item.acknowledged_at = item.acknowledged_at or now()
    db.commit()
    return handover_out(db, h)


@router.post("/{club_id}/handovers/{handover_id}/complete")
def complete_handover(club_id: int, handover_id: int, user: Me, db: DB):
    """Swaps the presidency in one transaction: there's never a moment with nobody, or two people, in charge."""
    need_club(db, user, club_id, "president")
    h = db.get(Handover, handover_id, with_for_update=True)
    if h is None or h.club_id != club_id or h.status != "open":
        raise not_found("open handover")
    left = [i for i in h.items if i.acknowledged_at is None]
    if left:
        raise conflict("not_ready", f"{len(left)} item{'s' if len(left) != 1 else ''} still to be ticked off.")
    for m in db.scalars(select(ClubMembership).where(ClubMembership.club_id == club_id).with_for_update()):
        if m.user_id == h.incoming_president_id:
            m.role = "president"
        elif m.role == "president":
            m.role = "member"
    old = db.scalar(select(Committee).where(Committee.club_id == club_id, Committee.is_current))
    if old:
        old.is_current, old.ends_on = False, date.today()
        for r in old.roles:
            if r.title == "President":
                r.successor_id = h.incoming_president_id
    db.add(Committee(club_id=club_id, label=h.label, starts_on=date.today(), roles=[
        CommitteeRole(title="President", user_id=h.incoming_president_id)]))
    h.status, h.completed_at = "completed", now()
    audit(db, "presidency_transferred", "club", club_id, f"Handover {h.label}", actor_id=user.id, club_id=club_id)
    db.commit()
    return handover_out(db, h)
