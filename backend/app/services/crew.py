"""Volunteers: loading them for the matching engine, offering work, and handling their answers."""
import secrets
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..core.db import now
from ..core.errors import conflict, invalid
from ..core.history import ASSIGNMENT_HOLDS, ASSIGNMENT_ON, TASK_DONE, move, record
from ..engine.matching import Job, Person, Slot, rank, why_not
from ..models import (
    Assignment,
    ClubMembership,
    Event,
    EventClub,
    EventMember,
    Skill,
    Task,
    User,
    UserSkill,
)
from .notify import tell


def job_for(task: Task, starts_at: datetime | None = None, ends_at: datetime | None = None) -> Job:
    return Job(
        task.id, task.title, Slot(starts_at or task.starts_at, ends_at or task.ends_at), task.skill_id,
        task.skill.name if task.skill else "", task.team_id, task.team.name if task.team else "",
        task.people_needed, task.criticality,
    )


def load_people(db: Session, event: Event, skill_id: int | None = None, only: list[int] | None = None) -> list[Person]:
    """Everyone the event could ask: its clubs' members, its team, and people in the shared pool."""
    insiders = set(db.scalars(
        select(ClubMembership.user_id).join(EventClub, EventClub.club_id == ClubMembership.club_id)
        .where(EventClub.event_id == event.id, EventClub.status == "active", ClubMembership.status == "active")
    )) | set(db.scalars(select(EventMember.user_id).where(EventMember.event_id == event.id)))
    query = select(User).where(User.institution_id == event.institution_id, User.campus_role == "student").options(
        selectinload(User.skills).selectinload(UserSkill.skill), selectinload(User.availability))
    query = query.where(User.id.in_(only)) if only is not None else query.where(
        User.id.in_(insiders) | User.shared_pool)
    users = db.scalars(query).all()

    busy, teams, done = {}, {}, {}
    rows = db.execute(
        select(Assignment.user_id, Assignment.status, Assignment.starts_at, Assignment.ends_at,
               Task.team_id, Task.event_id, Task.skill_id)
        .join(Task, Task.id == Assignment.task_id).where(Assignment.user_id.in_([u.id for u in users]))
    )
    for user_id, status, starts, ends, team_id, event_id, task_skill in rows:
        if status in ASSIGNMENT_HOLDS:
            busy.setdefault(user_id, []).append(Slot(starts, ends))
        if event_id == event.id and team_id and status in (*ASSIGNMENT_HOLDS, "completed"):
            teams.setdefault(user_id, set()).add(team_id)
        if status == "completed" and skill_id and task_skill == skill_id:
            done[user_id] = done.get(user_id, 0) + 1
    # Only this event's days count towards someone's hour limit.
    day = Slot(event.starts_at - timedelta(hours=24), event.ends_at + timedelta(hours=24))
    return [
        Person(
            id=u.id, name=u.name,
            skills={s.skill_id for s in u.skills if s.verified_by or not s.skill.needs_verification},
            unverified={s.skill_id for s in u.skills if s.skill.needs_verification and not s.verified_by},
            availability=[Slot(a.starts_at, a.ends_at) for a in u.availability],
            busy=[s for s in busy.get(u.id, []) if s.overlaps(day)], max_hours=u.max_hours,
            interests={i.lower() for i in u.interests}, opted_out={o.lower() for o in u.opted_out},
            team_ids=teams.get(u.id, set()), times_done=done.get(u.id, 0),
            eligible=u.id in insiders or u.shared_pool,
        )
        for u in users
    ]


def candidates(db: Session, event: Event, task: Task, starts_at: datetime | None = None):
    on_it = set(db.scalars(select(Assignment.user_id).where(
        Assignment.task_id == task.id, Assignment.status.in_((*ASSIGNMENT_HOLDS, "declined", "expired", "no_show")))))
    people = [p for p in load_people(db, event, task.skill_id) if p.id not in on_it]
    return rank(people, job_for(task, starts_at))


def why_person_cannot(db: Session, event: Event, user_id: int, job: Job) -> str | None:
    people = load_people(db, event, job.skill_id, only=[user_id])
    return why_not(people[0], job) if people else "Isn't a student here"


def staffing(db: Session, task: Task) -> tuple[int, int]:
    """(people who said yes, people asked and still thinking)"""
    counts = dict(db.execute(
        select(Assignment.status, func.count()).where(Assignment.task_id == task.id).group_by(Assignment.status)
    ).all())
    return sum(counts.get(s, 0) for s in ASSIGNMENT_ON), counts.get("offered", 0)


def sync_task_status(db: Session, task: Task, *, actor_id: int | None, cause: str | None = None) -> None:
    """Before work starts, a task's status follows its people."""
    if task.status not in ("ready", "assigned", "accepted") or task.people_needed == 0:
        return
    db.flush()
    yes, asked = staffing(db, task)
    wanted = "accepted" if yes >= task.people_needed else "assigned" if yes + asked else "ready"
    if wanted != task.status:
        text = {"accepted": "has everyone it needs", "assigned": "is waiting for people to answer",
                "ready": "needs people"}[wanted]
        move(db, "task", task, wanted, f"“{task.title}” {text}", actor_id=actor_id, event_id=task.event_id, cause=cause)


def offer(
    db: Session, event: Event, task: Task, user_id: int, *, actor_id: int, minutes: int = 24 * 60,
    cause: str | None = None, override: str = "", starts_at: datetime | None = None,
) -> Assignment:
    """Ask someone. The task row is locked, so two organisers can't overfill it."""
    db.refresh(task, with_for_update=True)
    if task.status in TASK_DONE:
        raise conflict("task_done", f"“{task.title}” is already {task.status}.")
    yes, asked = staffing(db, task)
    if yes + asked >= task.people_needed:
        raise conflict("task_full", f"“{task.title}” already has everyone it needs.")
    starts_at = starts_at or task.starts_at  # a stand-in joins from now, not from when the task began
    problem = why_person_cannot(db, event, user_id, job_for(task, starts_at))
    if problem and not override:
        raise conflict("not_suitable", f"{problem}.", reason=problem)
    user = db.get(User, user_id)
    assignment = db.scalar(select(Assignment).where(
        Assignment.task_id == task.id, Assignment.user_id == user_id, Assignment.status == "proposed"))
    if assignment is None:
        assignment = Assignment(task_id=task.id, user_id=user_id, starts_at=starts_at, ends_at=task.ends_at,
                                action_token=secrets.token_urlsafe(18))
        db.add(assignment)
        db.flush()
    # An offer never outlives the start of the task by more than a few minutes.
    expires = min(now() + timedelta(minutes=minutes), max(task.starts_at, now() + timedelta(minutes=10)))
    assignment.offer_expires_at = expires
    move(db, "assignment", assignment, "offered", f"Asked {user.name} to take “{task.title}”",
         actor_id=actor_id, event_id=event.id, cause=cause)
    db.flush()  # the overlap constraint speaks up here
    tell(db, [user_id], f"Can you take “{task.title}”?", f"For {event.name}. Please say yes or no.",
         link=f"/t/{assignment.action_token}", event_id=event.id, needs_ack=True, escalate_to=actor_id)
    sync_task_status(db, task, actor_id=actor_id, cause=cause)
    return assignment


def answer(db: Session, assignment: Assignment, accept: bool, *, actor_id: int) -> Assignment:
    from . import recovery  # recovery offers work, so it imports this module

    db.refresh(assignment, with_for_update=True)
    task, event = assignment.task, db.get(Event, assignment.task.event_id)
    name = assignment.user.name
    if accept and assignment.status == "accepted":
        return assignment  # tapping yes twice is fine
    if accept:
        if assignment.status == "offered" and assignment.offer_expires_at and assignment.offer_expires_at < now():
            raise conflict("offer_expired", "This offer has expired. Ask the organiser to send it again.")
        move(db, "assignment", assignment, "accepted", f"{name} said yes to “{task.title}”",
             actor_id=actor_id, event_id=event.id)
    else:
        move(db, "assignment", assignment, "declined", f"{name} can't do “{task.title}”",
             actor_id=actor_id, event_id=event.id)
        tell(db, organisers(db, event), f"{name} can't do “{task.title}”", "It needs someone else.",
             link=f"/events/{event.id}/crew", event_id=event.id)
    sync_task_status(db, task, actor_id=actor_id)
    recovery.after_answer(db, assignment, actor_id=actor_id)
    return assignment


def check_in(db: Session, assignment: Assignment, *, actor_id: int) -> Assignment:
    db.refresh(assignment, with_for_update=True)
    if assignment.status == "active":
        return assignment
    if assignment.starts_at - now() > timedelta(hours=2):
        raise conflict("too_early", "Check-in opens 2 hours before the task starts.")
    assignment.checked_in_at = now()
    move(db, "assignment", assignment, "active", f"{assignment.user.name} checked in for “{assignment.task.title}”",
         actor_id=actor_id, event_id=assignment.task.event_id)
    return assignment


def release(db: Session, assignment: Assignment, *, actor_id: int, cause: str | None = None) -> None:
    move(db, "assignment", assignment, "cancelled",
         f"{assignment.user.name} was taken off “{assignment.task.title}”",
         actor_id=actor_id, event_id=assignment.task.event_id, cause=cause)
    sync_task_status(db, assignment.task, actor_id=actor_id, cause=cause)


def organisers(db: Session, event: Event) -> set[int]:
    found = set(db.scalars(select(EventMember.user_id).where(EventMember.event_id == event.id)))
    return found or set(db.scalars(select(ClubMembership.user_id).where(
        ClubMembership.club_id == event.club_id, ClubMembership.role == "president")))


def pick_up_micro(db: Session, event: Event, task: Task, user: User) -> Assignment:
    """A small open job: the volunteer raises their hand, so it goes straight to accepted."""
    if not task.is_micro:
        raise invalid("An organiser hands out this task.")
    assignment = offer(db, event, task, user.id, actor_id=user.id)
    return answer(db, assignment, True, actor_id=user.id)


def propose(db: Session, event: Event, picks: list[tuple[int, int]], *, actor_id: int) -> int:
    """Saves a staffing draft. Proposed people aren't asked, or held, until the organiser sends offers."""
    count = 0
    for task_id, user_id in picks:
        task = db.get(Task, task_id)
        a = Assignment(task_id=task_id, user_id=user_id, starts_at=task.starts_at, ends_at=task.ends_at,
                       status="proposed", action_token=secrets.token_urlsafe(18))
        db.add(a)
        db.flush()
        record(db, "assignment", a, f"Drafted {db.get(User, user_id).name} for “{task.title}”",
               actor_id=actor_id, event_id=event.id)
        count += 1
    return count


def skill_name(db: Session, skill_id: int | None) -> str:
    return db.get(Skill, skill_id).name if skill_id else ""
