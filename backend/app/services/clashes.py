"""Finding dates that don't fit together, and suggesting a way out of each one."""
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, aliased

from ..models import Assignment, Booking, CalendarEntry, Event, EventMember, EventPost, EventTeam, Resource, RunItem, Task, User
from . import crew
from .bookings import alternatives, clashes as taken
from .pdf import clock, day

ALIVE = ("draft", "proposed", "approved", "live")


def when(a: datetime, b: datetime) -> str:
    return f"{day(a)}, {clock(a)} to {clock(b)}" if day(a) == day(b) else f"{day(a)} to {day(b)}"


def audience(db: Session, c: CalendarEntry) -> set[int]:
    """Who a meeting or rehearsal is for: its department, or everyone on the event's committee."""
    if not c.event_id:
        return set()
    posts = select(EventPost.user_id).where(EventPost.event_id == c.event_id)
    if c.team_id:
        lead = db.get(EventTeam, c.team_id).lead_id
        return set(db.scalars(posts.where(EventPost.team_id == c.team_id))) | ({lead} if lead else set())
    return set(db.scalars(posts)) | set(db.scalars(select(EventMember.user_id).where(EventMember.event_id == c.event_id)))


def next_free(db: Session, r: Resource, start: datetime, end: datetime) -> str | None:
    """The first gap of the same length in this room or for this thing, looking two weeks ahead."""
    long, at = end - start, start
    for _ in range(60):
        hit = taken(db, r.id, at, at + long)
        if not hit:
            return when(at, at + long)
        at = max(b.ends_at for b in hit)
        if at > start + timedelta(days=14):
            return None
    return None


def clear_date(db: Session, e: Event) -> str | None:
    """The nearest later day at the same hour with no other event, exam or holiday."""
    long = e.ends_at - e.starts_at
    for n in range(1, 31):
        a = e.starts_at + timedelta(days=n)
        if not db.scalar(select(Event.id).where(Event.institution_id == e.institution_id, Event.id != e.id, Event.status.in_(ALIVE), Event.starts_at < a + long, Event.ends_at > a).limit(1)) \
                and not db.scalar(select(CalendarEntry.id).where(CalendarEntry.institution_id == e.institution_id, CalendarEntry.kind.in_(("academic", "holiday")), CalendarEntry.starts_at < a + long, CalendarEntry.ends_at > a).limit(1)):
            return when(a, a + long)
    return None


def find(db: Session, e: Event) -> list[dict]:
    out: list[dict] = []

    def add(kind: str, title: str, detail: str, link: str, ideas: list) -> None:
        out.append({"key": f"{kind}-{e.id}-{len(out)}", "kind": kind, "title": title, "detail": detail, "link": link, "ideas": [i for i in ideas if i], "event": {"id": e.id, "name": e.name}})

    # Two bookings for one room or thing. The database never confirms both, so one of these is still only a request.
    mine, other = aliased(Booking), aliased(Booking)
    seen = set()
    for a, b, r in db.execute(select(mine, other, Resource).join(other, (other.resource_id == mine.resource_id) & (other.id != mine.id) & (other.starts_at < mine.ends_at) & (other.ends_at > mine.starts_at))
                              .join(Resource, Resource.id == mine.resource_id).where(mine.event_id == e.id, mine.status.in_(("requested", "confirmed")), other.status.in_(("requested", "confirmed")))):
        if (pair := frozenset((a.id, b.id))) in seen:
            continue
        seen.add(pair)
        them = db.get(Event, b.event_id)
        free = [x.name for x in alternatives(db, r, a.starts_at, a.ends_at)[:2]]
        gap = next_free(db, r, a.starts_at, a.ends_at)
        add("venue" if r.kind == "venue" else "equipment", f"{r.name} is wanted twice", f"{them.name if them.id != e.id else 'This event'} has asked for it too, {when(b.starts_at, b.ends_at)}.",
            f"/events/{e.id}/resources", [f"Use {' or '.join(free)}, free at that time" if free else None, f"Or take {r.name} on {gap}" if gap else None])
    # Two things on in one room at once, whichever event they belong to.
    x, y = aliased(RunItem), aliased(RunItem)
    for a, b in db.execute(select(x, y).join(y, (y.resource_id == x.resource_id) & (y.starts_at < x.ends_at) & (y.ends_at > x.starts_at) & (y.id != x.id)).where(
            x.event_id == e.id, (y.event_id != e.id) | (y.id > x.id), x.status.in_(("scheduled", "live")), y.status.in_(("scheduled", "live")))):
        r = db.get(Resource, a.resource_id)
        free = [q.name for q in alternatives(db, r, b.starts_at, b.ends_at)[:2]]
        add("venue", f"Two things in {r.name} at once", f"“{a.title}” and “{b.title}”, {when(max(a.starts_at, b.starts_at), min(a.ends_at, b.ends_at))}.", f"/events/{e.id}/schedule",
            [f"Move one to {' or '.join(free)}" if free else None, f"Or start “{b.title}” after {clock(a.ends_at)}"])
    # People drafted or booked for two shifts at once. Said-yes shifts can't overlap; drafts can.
    p, q = aliased(Assignment), aliased(Assignment)
    on = ("proposed", "offered", "accepted", "active")
    for a, b in db.execute(select(p, q).join(q, (q.user_id == p.user_id) & (q.id != p.id) & (q.starts_at < p.ends_at) & (q.ends_at > p.starts_at)).join(Task, Task.id == p.task_id).where(
            Task.event_id == e.id, p.status == "proposed", q.status.in_(on), (q.status != "proposed") | (q.id > p.id))):
        spare = [m.person.name for m in crew.candidates(db, e, a.task)[0] if m.person.id != a.user_id][:2]
        add("person", f"{a.user.name} is down for two shifts", f"“{a.task.title}” and “{b.task.title}”, {when(max(a.starts_at, b.starts_at), min(a.ends_at, b.ends_at))}.", f"/events/{e.id}/crew",
            [f"{' or '.join(spare)} could do “{a.task.title}”" if spare else "Nobody else fits this shift, so move its time"])
    # Meetings and rehearsals against the programme, shifts and rooms.
    for c in db.scalars(select(CalendarEntry).where(CalendarEntry.event_id == e.id, CalendarEntry.kind.in_(("meeting", "rehearsal")))):
        during = lambda m: (m.starts_at < c.ends_at, m.ends_at > c.starts_at)
        who = audience(db, c)
        busy = db.execute(select(User.name, Task.title).select_from(Assignment).join(User, User.id == Assignment.user_id).join(Task, Task.id == Assignment.task_id).where(
            Assignment.user_id.in_(who), Assignment.status.in_(("offered", "accepted", "active")), *during(Assignment)).order_by(User.name)).all()
        shows = db.scalars(select(RunItem).where(RunItem.event_id == e.id, RunItem.status.in_(("scheduled", "live")), *during(RunItem)).order_by(RunItem.starts_at)).all()
        after = max([s.ends_at for s in shows], default=c.ends_at)
        if busy or shows:
            add("meeting", f"“{c.title}” clashes", " ".join([*(f"It overlaps “{s.title}”." for s in shows[:2]), f"{', '.join(sorted({n for n, _ in busy})[:3])} {'are' if len({n for n, _ in busy}) > 1 else 'is'} on a shift then." if busy else ""]).strip(),
                f"/events/{e.id}/calendar", [f"Move it to {when(after, after + (c.ends_at - c.starts_at))}" if shows else "Pick a time after their shifts"])
        if c.resource_id and (hit := [b for b in taken(db, c.resource_id, c.starts_at, c.ends_at) if b.event_id != e.id]):
            r = db.get(Resource, c.resource_id)
            free = [z.name for z in alternatives(db, r, c.starts_at, c.ends_at)[:2]]
            add("venue", f"“{c.title}” needs {r.name}", f"{db.get(Event, hit[0].event_id).name} has it, {when(hit[0].starts_at, hit[0].ends_at)}.", f"/events/{e.id}/calendar", [f"Use {' or '.join(free)}" if free else None])
    # Exams, holidays and other clubs' events on the same day.
    for c in db.scalars(select(CalendarEntry).where(CalendarEntry.institution_id == e.institution_id, CalendarEntry.event_id.is_(None), CalendarEntry.kind.in_(("academic", "holiday")),
                                                    CalendarEntry.starts_at < e.ends_at, CalendarEntry.ends_at > e.starts_at)):
        better = clear_date(db, e)
        add("date", f"{e.name} falls on {c.title}", f"{'A holiday' if c.kind == 'holiday' else 'On the academic calendar'}, {when(c.starts_at, c.ends_at)}.", "/calendar", [f"{better} is clear" if better else None])
    for o in db.scalars(select(Event).where(Event.institution_id == e.institution_id, Event.id != e.id, Event.status.in_(("approved", "live")), Event.starts_at < e.ends_at, Event.ends_at > e.starts_at)):
        better = clear_date(db, e) if e.status in ("draft", "proposed") else None
        add("date", f"{o.name} is on at the same time", f"{when(o.starts_at, o.ends_at)}. You may be after the same people.", f"/events/{o.id}", [f"{better} is clear" if better else "Agree with them who goes when"])
    return out
