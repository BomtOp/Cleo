"""The campus home: every club, what's on, news, and what's waiting for the person looking."""
from datetime import timedelta

from fastapi import APIRouter
from sqlalchemy import func, or_, select

from ..core.db import now
from ..core.security import DB, Me
from ..models import (
    Announcement,
    Application,
    Assignment,
    Club,
    ClubMembership,
    ClubTask,
    Event,
    Payment,
    Permission,
    RecruitmentDrive,
    Registration,
    Task,
    User,
)
from .clubs import list_clubs
from .events import list_events, waiting_approvals

router = APIRouter(prefix="/campus", tags=["campus"])


@router.get("")
def campus(user: Me, db: DB):
    clubs = list_clubs(user, db)
    events = [e for e in list_events(user, db) if e["status"] in ("approved", "live") and e["ends_at"] > now()]
    events.sort(key=lambda e: (e["status"] != "live", e["starts_at"]))
    return {
        "todo": waiting_for(db, user),
        "events": events,
        "clubs": clubs,
        "news": news(db, user, {c["id"]: c["name"] for c in clubs}, [c["id"] for c in clubs if c["my_role"]]),
        "people": db.scalar(select(func.count(func.distinct(ClubMembership.user_id))).join(
            Club, Club.id == ClubMembership.club_id).where(
                ClubMembership.status == "active", Club.institution_id == user.institution_id)),
    }


def news(db, user: User, names: dict[int, str], mine: list[int]) -> list[dict]:
    """Public news from every club, and members-only news from the person's own."""
    rows = db.execute(select(Announcement, User.name).join(User, User.id == Announcement.author_id).where(
        Announcement.club_id.in_(names), or_(Announcement.is_public, Announcement.club_id.in_(mine)))
        .order_by(Announcement.created_at.desc()).limit(6))
    return [{"id": a.id, "title": a.title, "body": a.body, "created_at": a.created_at, "author": author, "is_public": a.is_public,
             "club": {"id": a.club_id, "name": names[a.club_id]}} for a, author in rows]


def waiting_for(db, user: User) -> list[dict]:
    """Things only this person can move on, most urgent first."""
    out = []

    def add(title: str, detail: str, link: str, action: str, at=None):
        out.append({"title": title, "detail": detail, "link": link, "action": action, "at": at})

    shifts = db.execute(select(Assignment, Task.title, Event.name).join(Task, Task.id == Assignment.task_id).join(
        Event, Event.id == Task.event_id).where(
            Assignment.user_id == user.id, Assignment.ends_at > now(), Event.status.in_(("approved", "live")),
            Assignment.status.in_(("offered", "accepted"))).order_by(Assignment.starts_at)).all()
    for a, title, event in shifts:
        if a.status == "offered":
            add(f"Can you do “{title}”?", event, "/me", "Answer", a.starts_at)
    for ap in waiting_approvals(user, db):
        if ap["my_turn"]:
            add(f"Approve {ap['event']['name']}", ap["event"]["club"]["name"], "/approvals", "Decide")
    for p, event in db.execute(select(Permission, Event.name).join(Event, Event.id == Permission.event_id).where(
            Permission.decider_id == user.id, Permission.status == "waiting", Event.status.not_in(("closed", "cancelled"))).order_by(Permission.id)):
        add(p.title, f"{event} needs your yes", "/approvals", "Decide", p.needed_by)
    for p in db.scalars(select(Payment).where(Payment.user_id == user.id, Payment.status == "pending", Payment.holds_until > now())):
        add(p.label, "Held for you until you pay", f"/me/payments/{p.id}", "Pay", p.holds_until)
    leads = db.scalars(select(ClubMembership.club_id).where(
        ClubMembership.user_id == user.id, ClubMembership.status == "active", ClubMembership.role != "member")).all()
    for club_id, name, count in db.execute(select(Club.id, Club.name, func.count()).join(
            RecruitmentDrive, RecruitmentDrive.club_id == Club.id).join(Application, Application.drive_id == RecruitmentDrive.id).where(
                Club.id.in_(leads), Application.status == "applied").group_by(Club.id, Club.name)):
        add(f"{count} {'person wants' if count == 1 else 'people want'} to join", name, f"/clubs/{club_id}/recruitment", "Look")
    for a, title, event in shifts:
        if a.status == "accepted" and a.starts_at < now() + timedelta(days=2):
            add(title, f"Your next shift. {event}", "/me", "Open", a.starts_at)
            break
    for t, name in db.execute(select(ClubTask, Club.name).join(Club, Club.id == ClubTask.club_id).where(
            ClubTask.assignee_id == user.id, ClubTask.status != "done").order_by(ClubTask.due_at.nulls_last()).limit(3)):
        add(t.title, f"{name}, due" if t.due_at else name, f"/clubs/{t.club_id}/board", "Open", t.due_at)
    ticket = db.execute(select(Event.name, Event.starts_at).join(Registration, Registration.event_id == Event.id).where(
        Registration.user_id == user.id, Registration.status == "confirmed", Registration.checked_in_at.is_(None),
        Event.status.in_(("approved", "live")), Event.ends_at > now()).order_by(Event.starts_at)).first()
    if ticket:
        add(ticket.name, "You have a ticket", "/me/tickets", "Show it", ticket.starts_at)
    return out
