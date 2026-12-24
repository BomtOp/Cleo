"""Who may do what. Everything is scoped to a club or an event; there is no global 'organiser'."""
from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from ..models import Assignment, Club, ClubMembership, Event, EventClub, EventMember, EventPost, EventTeam, Task, User
from .db import now
from .errors import forbidden, not_found

# Events anyone on campus can see. The rest are only for the people working on them.
PUBLIC = ("approved", "live", "wrap_up", "closed")
RANK = {None: 0, "member": 1, "lead": 2, "president": 3}


def club_role(db: Session, user: User | None, club_id: int) -> str | None:
    if user is None:
        return None
    return db.scalar(select(ClubMembership.role).where(
        ClubMembership.club_id == club_id, ClubMembership.user_id == user.id, ClubMembership.status == "active"
    ))


def need_club(db: Session, user: User, club_id: int, at_least: str) -> Club:
    club = db.get(Club, club_id)
    if club is None or club.institution_id != user.institution_id:
        raise not_found("club")
    if user.campus_role != "admin" and RANK[club_role(db, user, club_id)] < RANK[at_least]:
        raise forbidden(f"Only a {club.name} {at_least} can do that.")
    return club


def event_role(db: Session, user: User | None, event: Event) -> str:
    """lead > organiser > faculty (looks, doesn't touch) > crew > guest"""
    if user is None or user.institution_id != event.institution_id:
        return "guest"
    if user.campus_role == "admin":
        return "lead"
    member = db.get(EventMember, (event.id, user.id))
    host_role = club_role(db, user, event.club_id)
    if (member and member.role == "lead") or host_role == "president":
        return "lead"
    if member or host_role == "lead":
        return "organiser"
    partner_lead = db.scalar(select(exists().where(
        EventClub.event_id == event.id, EventClub.status == "active", EventClub.can_edit,
        ClubMembership.club_id == EventClub.club_id, ClubMembership.user_id == user.id,
        ClubMembership.status == "active", ClubMembership.role.in_(("president", "lead")),
    )))
    if partner_lead:
        return "organiser"
    if user.campus_role == "faculty":
        return "faculty"
    on_crew = db.scalar(select(exists().where(
        Assignment.task_id == Task.id, Task.event_id == event.id, Assignment.user_id == user.id,
        Assignment.status.in_(("offered", "accepted", "active", "completed")),
    )))
    if on_crew:
        return "crew"
    if db.scalar(select(exists().where(EventPost.event_id == event.id, EventPost.user_id == user.id))):
        return "crew"
    in_club = db.scalar(select(exists().where(
        EventClub.event_id == event.id, EventClub.status == "active", ClubMembership.club_id == EventClub.club_id,
        ClubMembership.user_id == user.id, ClubMembership.status == "active",
    )))
    return "crew" if in_club else "guest"


def get_event(db: Session, user: User | None, event_id: int, *roles: str) -> Event:
    event = db.get(Event, event_id)
    if event is None or (user and event.institution_id != user.institution_id):
        raise not_found("event")
    if roles and event_role(db, user, event) not in roles:
        raise forbidden("Only this event's " + ("team" if len(roles) > 2 else "organisers") + " can do that.")
    return event


MANAGE = ("lead", "organiser")
INSIDE = ("lead", "organiser", "faculty", "crew")


def may_approve_recovery(db: Session, user: User, event: Event) -> bool:
    role = event_role(db, user, event)
    if role == "lead":
        return True
    member = db.get(EventMember, (event.id, user.id))
    return bool(role == "organiser" and member and member.can_approve_until and member.can_approve_until > now())


def runs_team(db: Session, user: User, event: Event, team_id: int | None) -> bool:
    """Organisers run every department. A department's head runs their own and nothing else."""
    if event_role(db, user, event) in MANAGE:
        return True
    if not team_id:
        return False
    team = db.get(EventTeam, team_id)
    return bool(team and team.event_id == event.id and (team.lead_id == user.id or db.scalar(select(exists().where(
        EventPost.event_id == event.id, EventPost.team_id == team_id, EventPost.user_id == user.id, EventPost.level.in_(("dept_head", "joint_head")))))))


def may_run(db: Session, user: User, event: Event, area: str) -> bool:
    """Organisers run everything. A department that looks after the photos, say, lets its head run the photos."""
    if event_role(db, user, event) in MANAGE:
        return True
    return any(runs_team(db, user, event, t) for t in db.scalars(select(EventTeam.id).where(EventTeam.event_id == event.id, EventTeam.looks_after == area)))


def areas_run(db: Session, user: User | None, event: Event, role: str) -> list[str]:
    """The parts of an event this person manages, so the menus can show them."""
    if role in MANAGE:
        return ["photos", "guests", "sponsors", "money", "kit"]
    if user is None:
        return []
    rows = db.execute(select(EventTeam.id, EventTeam.looks_after).where(EventTeam.event_id == event.id, EventTeam.looks_after != ""))
    return sorted({area for team, area in rows if runs_team(db, user, event, team)})


def need_area(db: Session, user: User, event_id: int, area: str, *, look: bool = False) -> Event:
    """`look` also lets faculty read."""
    event = get_event(db, user, event_id)
    if not may_run(db, user, event, area) and not (look and event_role(db, user, event) == "faculty"):
        raise forbidden("Only this event's organisers, or the head of the department that looks after this, can do that.")
    return event


def need_team(db: Session, user: User, event_id: int, team_id: int | None) -> Event:
    event = get_event(db, user, event_id, *INSIDE)
    if not runs_team(db, user, event, team_id):
        raise forbidden("Only this event's organisers, or the head of that department, can do that.")
    return event
