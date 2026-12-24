"""Events: lifecycle, approvals, plan, crew, bookings, schedule and the command centre."""
import re
import secrets
from datetime import datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from ..core.config import settings
from ..core.db import now
from ..core.errors import AppError, conflict, forbidden, invalid, not_found
from ..core.history import ASSIGNMENT_HOLDS, ASSIGNMENT_ON, INCIDENT_CLOSED, TASK_DONE, audit, move, record
from ..core.idempotency import Key, once
from ..core.permissions import areas_run, INSIDE, MANAGE, PUBLIC, club_role, event_role, get_event, may_approve_recovery, need_club, need_team, runs_team
from ..core.security import DB, MaybeMe, Me
from ..engine import blueprint, schedule
from ..engine.graph import blast_radius, critical_path
from ..engine.staffing import solve
from ..models import (
    Approval,
    Assignment,
    Booking,
    Club,
    Event,
    EventClub,
    EventMember,
    EventTeam,
    Incident,
    Institution,
    Payment,
    Registration,
    Resource,
    Review,
    Runbook,
    RunItem,
    StateTransition,
    SwapRequest,
    Task,
    TaskDependency,
    User,
    Zone,
)
from ..services import bookings, crew, kit, planning, recovery, tickets
from ..services.notify import tell
from .clubs import get_or_404, names

router = APIRouter(prefix="/events", tags=["events"])


# ---- list, create, lifecycle

def rating(db, *where) -> dict:
    n, average = db.execute(select(func.count(), func.avg(Review.stars)).where(~Review.hidden, *where)).one()
    return {"count": n, "average": round(float(average), 1) if n else None}


def event_out(db, e: Event, user: User | None) -> dict:
    going = e.walk_ins + db.scalar(select(func.count()).select_from(Registration).where(
        Registration.event_id == e.id, Registration.status == "confirmed"))
    mine = db.scalar(select(Registration.status).where(
        Registration.event_id == e.id, Registration.user_id == user.id)) if user else None
    club = db.get(Club, e.club_id)
    role = event_role(db, user, e)
    return {
        "id": e.id, "name": e.name, "slug": e.slug, "summary": e.summary, "status": e.status, "starts_at": e.starts_at,
        "ends_at": e.ends_at, "capacity": e.capacity, "going": going, "walk_ins": e.walk_ins, "registration_open": e.registration_open,
        "club": {"id": club.id, "name": club.name, "colour": club.colour}, "my_registration": mine, "poster": e.poster, "bring": e.bring,
        "price": e.price, "seats_left": max(0, e.capacity - tickets.taken(db, e.id)), "ideas_open": e.ideas_open, "rating": rating(db, Review.event_id == e.id),
        "my_role": role, "runs": areas_run(db, user, e, role),
    }


@router.get("")
def list_events(user: Me, db: DB):
    rows = db.scalars(select(Event).where(Event.institution_id == user.institution_id).order_by(Event.starts_at)).all()
    out = [event_out(db, e, user) for e in rows]
    return [e for e in out if e["my_role"] != "guest" or e["status"] in PUBLIC]


class NewEvent(BaseModel):
    club_id: int
    name: str = Field(min_length=3, max_length=100)
    summary: str = Field("", max_length=1000)
    starts_at: datetime
    ends_at: datetime
    capacity: int = Field(100, ge=1, le=20000)
    # Optional starting plan: an edited blueprint draft, or a runbook from an earlier event.
    tasks: list[blueprint.DraftTask] = Field([], max_length=100)
    runbook_id: int | None = None


def slugify(db, name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:50] or "event"
    return base if not db.scalar(select(Event.id).where(Event.slug == base)) else f"{base}-{secrets.token_hex(3)}"


@router.post("", status_code=201)
def create_event(body: NewEvent, user: Me, db: DB, key: Key = None):
    need_club(db, user, body.club_id, "lead")
    if body.ends_at <= body.starts_at:
        raise invalid("The event has to end after it starts.")
    if body.starts_at < now() - timedelta(hours=1):
        raise invalid("The event can't start in the past.")

    def work():
        event = Event(institution_id=user.institution_id, slug=slugify(db, body.name), created_by=user.id,
                      **body.model_dump(exclude={"tasks", "runbook_id"}))
        db.add(event)
        db.flush()
        db.add_all([EventClub(event_id=event.id, club_id=body.club_id, can_edit=True),
                    EventMember(event_id=event.id, user_id=user.id, role="lead")])
        record(db, "event", event, f"{user.name} started planning {event.name}", actor_id=user.id, event_id=event.id)
        tasks = body.tasks
        if body.runbook_id:
            book = get_or_404(db, Runbook, body.runbook_id, "runbook", club_id=body.club_id)
            tasks = [blueprint.DraftTask(**t) for t in book.content["tasks"]]
        add_draft_tasks(db, event, tasks, user.id)
        return {"id": event.id, "slug": event.slug}

    return once(db, user, key, work)


def add_draft_tasks(db, event: Event, drafts: list[blueprint.DraftTask], actor_id: int) -> None:
    from ..models import Skill

    skills = dict(db.execute(select(Skill.name, Skill.id)).all())
    teams, made = {}, {}
    for d in drafts:
        if d.key in made:
            raise invalid(f"Two tasks share the key “{d.key}”.")
        if d.team and d.team not in teams:
            teams[d.team] = EventTeam(event_id=event.id, name=d.team)
            db.add(teams[d.team])
            db.flush()
        start = event.starts_at + timedelta(minutes=d.start)
        task = Task(event_id=event.id, team_id=teams[d.team].id if d.team else None, title=d.title,
                    skill_id=skills.get(d.skill), people_needed=0 if d.kind == "milestone" else d.people,
                    criticality=d.criticality, kind=d.kind, starts_at=start,
                    ends_at=start + timedelta(minutes=max(5, d.length)))
        db.add(task)
        db.flush()
        made[d.key] = task
        record(db, "task", task, f"Added “{task.title}”", actor_id=actor_id, event_id=event.id)
    for d in drafts:
        for kind, keys in (("hard", d.needs), ("soft", d.prefers)):
            for k in keys:
                if k in made:
                    planning.link(db, event, made[k], made[d.key], kind, actor_id=actor_id)
                    db.flush()


class Brief(BaseModel):
    text: str = Field(min_length=5, max_length=2000)


@router.post("/blueprint")
def make_blueprint(body: Brief, _: Me):
    return blueprint.draft(body.text)


@router.get("/{event_id}")
def event_detail(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id)
    out = event_out(db, e, user)
    if out["my_role"] == "guest":
        if e.status in ("draft", "proposed", "cancelled"):
            raise not_found("event")
        return out
    members = db.scalars(select(EventMember).where(EventMember.event_id == e.id)).all()
    clubs = db.execute(select(Club.id, Club.name, EventClub.can_edit).join(EventClub, EventClub.club_id == Club.id).where(
        EventClub.event_id == e.id, EventClub.status == "active")).all()
    approvals = db.scalars(select(Approval).where(Approval.event_id == e.id).order_by(Approval.round, Approval.step)).all()
    who = names(db, [a.decided_by for a in approvals])
    return out | {
        "graph_version": e.graph_version, "lessons": e.lessons, "objectives": e.objectives, "previous_id": e.previous_id,
        "can_approve_recovery": may_approve_recovery(db, user, e),
        "members": [{"user_id": m.user_id, "name": m.user.name, "role": m.role,
                     "can_approve_until": m.can_approve_until} for m in members],
        "clubs": [{"id": c.id, "name": c.name, "can_edit": c.can_edit, "host": c.id == e.club_id} for c in clubs],
        "approvals": [{"id": a.id, "round": a.round, "step": a.step, "approver_role": a.approver_role,
                       "status": a.status, "reason": a.reason, "decided_by": who.get(a.decided_by)} for a in approvals],
    }


class EditEvent(BaseModel):
    summary: str | None = Field(None, max_length=1000)
    capacity: int | None = Field(None, ge=1, le=20000)
    price: int | None = Field(None, ge=0, le=10_000)  # only for tickets taken from now on
    registration_open: bool | None = None
    lessons: str | None = Field(None, max_length=5000)
    objectives: str | None = Field(None, max_length=2000)
    previous_id: int | None = None  # the edition before this one
    bring: list[Annotated[str, Field(min_length=1, max_length=60)]] | None = Field(None, max_length=20)


@router.patch("/{event_id}")
def edit_event(event_id: int, body: EditEvent, user: Me, db: DB):
    e = planning.lock_event(db, get_event(db, user, event_id, *MANAGE))
    if body.previous_id:
        get_or_404(db, Event, body.previous_id, "event", club_id=e.club_id)
        if body.previous_id == e.id:
            raise invalid("An event can't be its own earlier edition.")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(e, k, v)
    db.flush()
    if body.capacity or body.registration_open:
        tickets.promote(db, e)
    db.commit()
    return event_out(db, e, user)


class Step(BaseModel):
    to: Literal["proposed", "live", "wrap_up", "closed", "cancelled", "draft"]
    reason: str = Field("", max_length=500)


@router.post("/{event_id}/status")
def change_event_status(event_id: int, body: Step, user: Me, db: DB):
    e = planning.lock_event(db, get_event(db, user, event_id, "lead"))
    words = {"proposed": "sent for approval", "live": "is live", "wrap_up": "is wrapping up", "closed": "is closed",
             "cancelled": f"was cancelled: {body.reason}", "draft": "is back in draft"}
    if body.to == "cancelled" and not body.reason:
        raise invalid("Say why, so people know.")
    if body.to == "closed":
        still = db.scalar(select(func.count()).select_from(Task).where(Task.event_id == e.id, Task.status.not_in(TASK_DONE)))
        open_incidents = db.scalar(select(func.count()).select_from(Incident).where(
            Incident.event_id == e.id, Incident.status.not_in(INCIDENT_CLOSED)))
        if still or open_incidents:
            raise conflict("loose_ends", f"Finish or cancel {still} tasks and {open_incidents} open problems first.")
    move(db, "event", e, body.to, f"{e.name} {words[body.to]}", actor_id=user.id, event_id=e.id)
    if body.to == "proposed":
        start_approvals(db, e)
    if body.to == "cancelled":
        for t in db.scalars(select(Task).where(Task.event_id == e.id, Task.status.not_in(TASK_DONE))).all():
            planning.change_status(db, e, t, "cancelled", actor_id=user.id, manager=True, reason=body.reason)
        for b in db.scalars(select(Booking).where(Booking.event_id == e.id, Booking.status.in_(("requested", "confirmed")))):
            bookings.cancel(db, b, actor_id=user.id)
        for p in db.scalars(select(Payment).where(Payment.event_id == e.id, Payment.status.in_(("pending", "paid"))).with_for_update()):
            tickets.undo(db, p, f"{e.name} was cancelled.", actor_id=user.id)
        guests = db.scalars(select(Registration.user_id).where(
            Registration.event_id == e.id, Registration.status != "cancelled"))
        tell(db, guests, f"{e.name} was cancelled", body.reason, link="/events", event_id=e.id)
    db.commit()
    return event_out(db, e, user)


def start_approvals(db, e: Event) -> None:
    """Faculty first; a campus administrator too when the event is big. The limit is set per institution."""
    chain = ["faculty"] + (["admin"] if e.capacity > db.get(Institution, e.institution_id).admin_approval_over else [])
    last = db.scalar(select(func.max(Approval.round)).where(Approval.event_id == e.id)) or 0
    db.add_all([Approval(event_id=e.id, round=last + 1, step=i, approver_role=r) for i, r in enumerate(chain, 1)])
    _ask_approver(db, e, chain[0])


def _ask_approver(db, e: Event, role: str) -> None:
    people = db.scalars(select(User.id).where(User.institution_id == e.institution_id, User.campus_role == role))
    tell(db, people, f"{e.name} needs your approval", e.summary, link="/approvals", event_id=e.id, needs_ack=True)


approvals_router = APIRouter(prefix="/approvals", tags=["approvals"])


@approvals_router.get("")
def waiting_approvals(user: Me, db: DB):
    if user.campus_role == "student":
        return []
    rows = db.execute(select(Approval, Event).join(Event, Event.id == Approval.event_id).where(
        Event.institution_id == user.institution_id, Event.status == "proposed", Approval.status == "pending")
        .order_by(Event.starts_at, Approval.step)).all()
    out, seen = [], set()
    for a, e in rows:
        if e.id not in seen:  # only the first undecided step is anyone's turn
            seen.add(e.id)
            out.append({"id": a.id, "step": a.step, "approver_role": a.approver_role, "event": event_out(db, e, user),
                        "readiness": planning.readiness(db, e)["score"],
                        "my_turn": user.campus_role == a.approver_role or user.campus_role == "admin"})
    return out


class Decision(BaseModel):
    approve: bool
    reason: str = Field("", max_length=500)


@approvals_router.post("/{approval_id}/decide")
def decide_approval(approval_id: int, body: Decision, user: Me, db: DB):
    a = db.get(Approval, approval_id)
    if a is None:
        raise not_found("approval")
    e = planning.lock_event(db, get_event(db, user, a.event_id))
    db.refresh(a, with_for_update=True)
    if a.status != "pending" or e.status != "proposed":
        raise conflict("already_decided", "This was already decided.")
    earlier = db.scalar(select(Approval.id).where(
        Approval.event_id == e.id, Approval.round == a.round, Approval.step < a.step, Approval.status == "pending"))
    override = user.campus_role == "admin" and a.approver_role != "admin"
    if user.campus_role != a.approver_role and not override:
        raise forbidden(f"This step is for {a.approver_role}.")
    if earlier:
        raise conflict("not_your_turn", "An earlier approval is still waiting.")
    if (override or not body.approve) and not body.reason:
        raise invalid("Give a reason. It goes on the record.")
    a.status, a.decided_by, a.decided_at = "approved" if body.approve else "rejected", user.id, now()
    a.reason = body.reason
    if override:
        audit(db, "approval_override", "event", e.id, body.reason, actor_id=user.id, event_id=e.id)
    team = crew.organisers(db, e)
    db.flush()
    if not body.approve:
        move(db, "event", e, "draft", f"{e.name} was sent back: {body.reason}", actor_id=user.id, event_id=e.id)
        for later in db.scalars(select(Approval).where(Approval.event_id == e.id, Approval.round == a.round,
                                                       Approval.status == "pending")):
            later.status = "skipped"
        tell(db, team, f"{e.name} was sent back", body.reason, link=f"/events/{e.id}", event_id=e.id, needs_ack=True)
    else:
        record(db, "event", e, f"{user.name} approved step {a.step}", actor_id=user.id, event_id=e.id)
        nxt = db.scalar(select(Approval).where(Approval.event_id == e.id, Approval.round == a.round,
                                               Approval.status == "pending").order_by(Approval.step))
        if nxt:
            _ask_approver(db, e, nxt.approver_role)
        else:
            move(db, "event", e, "approved", f"{e.name} is approved", actor_id=user.id, event_id=e.id)
            tell(db, team, f"{e.name} is approved!", link=f"/events/{e.id}", event_id=e.id)
    db.commit()
    return {"event_status": e.status}


class TeamMember(BaseModel):
    user_id: int
    role: Literal["lead", "organiser"] = "organiser"
    can_approve_until: datetime | None = None


@router.put("/{event_id}/members")
def set_event_member(event_id: int, body: TeamMember, user: Me, db: DB):
    """Add an organiser, or lend one the right to approve recoveries until a set time."""
    e = get_event(db, user, event_id, "lead")
    person = get_or_404(db, User, body.user_id, "person", institution_id=user.institution_id)
    m = db.get(EventMember, (e.id, body.user_id)) or EventMember(event_id=e.id, user_id=body.user_id)
    m.role, m.can_approve_until = body.role, body.can_approve_until
    db.add(m)
    audit(db, "event_access", "event", e.id, f"{person.name}: {body.role}"
          + (f", can approve recoveries until {body.can_approve_until:%d %b %H:%M} UTC" if body.can_approve_until else ""),
          actor_id=user.id, event_id=e.id)
    tell(db, [person.id], f"You're now {'the lead' if body.role == 'lead' else 'an organiser'} on {e.name}",
         link=f"/events/{e.id}", event_id=e.id)
    db.commit()
    return {"ok": True}


@router.delete("/{event_id}/clubs/{club_id}")
def revoke_club(event_id: int, club_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, "lead")
    row = db.get(EventClub, (e.id, club_id))
    if row is None or club_id == e.club_id:
        raise invalid("The host club can't be removed.")
    row.status = "revoked"
    audit(db, "club_access_revoked", "event", e.id, db.get(Club, club_id).name, actor_id=user.id, event_id=e.id, club_id=club_id)
    db.commit()
    return {"ok": True}


# ---- plan

def task_out(t: Task, yes: int = 0, asked: int = 0) -> dict:
    return {
        "id": t.id, "title": t.title, "description": t.description, "kind": t.kind, "status": t.status,
        "criticality": t.criticality, "team": t.team.name if t.team else None, "team_id": t.team_id,
        "skill": t.skill.name if t.skill else None, "skill_id": t.skill_id, "people_needed": t.people_needed,
        "people_yes": yes, "people_asked": asked, "is_micro": t.is_micro, "owner_id": t.owner_id,
        "starts_at": t.starts_at, "ends_at": t.ends_at, "blocked_reason": t.blocked_reason, "version": t.version,
    }


@router.get("/{event_id}/plan")
def plan(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *INSIDE)
    tasks = db.scalars(select(Task).where(Task.event_id == e.id).order_by(Task.starts_at, Task.id)).all()
    counts: dict[int, dict] = {}
    for task_id, status, n in db.execute(select(Assignment.task_id, Assignment.status, func.count()).join(Task).where(
            Task.event_id == e.id).group_by(Assignment.task_id, Assignment.status)):
        counts.setdefault(task_id, {})[status] = n
    nodes, edges = planning.load_graph(db, e.id)
    return {
        "graph_version": e.graph_version,
        "tasks": [task_out(t, sum(counts.get(t.id, {}).get(s, 0) for s in (*ASSIGNMENT_ON, "completed")),
                           counts.get(t.id, {}).get("offered", 0)) for t in tasks],
        "links": [{"before": x.before, "after": x.after, "kind": x.kind} for x in edges],
        "critical_path": critical_path([n for n in nodes if n.status != "cancelled"],
                                       [x for x in edges if all(n.status != "cancelled" for n in nodes if n.id in (x.before, x.after))]),
        "teams": [{"id": t.id, "name": t.name} for t in db.scalars(select(EventTeam).where(EventTeam.event_id == e.id))],
    }


class TaskIn(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    description: str = Field("", max_length=1000)
    kind: Literal["task", "milestone"] = "task"
    criticality: Literal["low", "normal", "high", "critical"] = "normal"
    team_id: int | None = None
    skill_id: int | None = None
    people_needed: int = Field(1, ge=0, le=100)
    is_micro: bool = False
    owner_id: int | None = None
    starts_at: datetime
    ends_at: datetime


def _check_task(db, e: Event, body: TaskIn) -> None:
    if body.ends_at <= body.starts_at:
        raise invalid("The task has to end after it starts.")
    if body.team_id:
        get_or_404(db, EventTeam, body.team_id, "team", event_id=e.id)
    if e.status in ("closed", "cancelled"):
        raise conflict("event_over", "This event is over, so its plan is locked.")


@router.post("/{event_id}/tasks", status_code=201)
def add_task(event_id: int, body: TaskIn, user: Me, db: DB, key: Key = None):
    e = need_team(db, user, event_id, body.team_id)
    _check_task(db, e, body)

    def work():
        planning.lock_event(db, e)
        t = Task(event_id=e.id, **body.model_dump())
        if t.kind == "milestone":
            t.people_needed = 0
        db.add(t)
        e.graph_version += 1
        record(db, "task", t, f"Added “{body.title}”", actor_id=user.id, event_id=e.id)
        db.flush()
        return task_out(t)

    return once(db, user, key, work)


class TaskEdit(TaskIn):
    version: int  # the version you were looking at


@router.put("/{event_id}/tasks/{task_id}")
def edit_task(event_id: int, task_id: int, body: TaskEdit, user: Me, db: DB):
    e = planning.lock_event(db, get_event(db, user, event_id, *MANAGE))
    t = get_or_404(db, Task, task_id, "task", event_id=e.id)
    db.refresh(t, with_for_update=True)
    _check_task(db, e, body)
    if t.version != body.version:
        raise conflict("changed_meanwhile", "Someone else changed this task. Have a look at the new version first.",
                       current=t.version)
    if (body.starts_at, body.ends_at) != (t.starts_at, t.ends_at):
        planning.move_task(db, e, t, body.starts_at, body.ends_at, actor_id=user.id)
    for k, v in body.model_dump(exclude={"version", "starts_at", "ends_at"}).items():
        setattr(t, k, v)
    t.version += 1
    e.graph_version += 1
    record(db, "task", t, f"Changed “{t.title}”", actor_id=user.id, event_id=e.id)
    crew.sync_task_status(db, t, actor_id=user.id)
    db.commit()
    return task_out(t, *crew.staffing(db, t))


class TaskStatus(BaseModel):
    to: Literal["ready", "in_progress", "blocked", "completed", "waived", "cancelled", "reopened"]
    reason: str = Field("", max_length=300)


@router.post("/{event_id}/tasks/{task_id}/status")
def set_task_status(event_id: int, task_id: int, body: TaskStatus, user: Me, db: DB, key: Key = None):
    e = get_event(db, user, event_id, *INSIDE)
    t = get_or_404(db, Task, task_id, "task", event_id=e.id)
    manager = runs_team(db, user, e, t.team_id)

    def work():
        planning.change_status(db, e, t, body.to, actor_id=user.id, manager=manager, reason=body.reason)
        return task_out(t, *crew.staffing(db, t))

    return once(db, user, key, work)


class Link(BaseModel):
    before: int
    after: int
    kind: Literal["hard", "soft"] = "hard"


@router.post("/{event_id}/links", status_code=201)
def add_link(event_id: int, body: Link, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    before, after = (get_or_404(db, Task, i, "task", event_id=e.id) for i in (body.before, body.after))
    planning.link(db, e, before, after, body.kind, actor_id=user.id)
    db.commit()
    return {"graph_version": e.graph_version}


@router.delete("/{event_id}/links/{before}/{after}")
def remove_link(event_id: int, before: int, after: int, user: Me, db: DB):
    e = planning.lock_event(db, get_event(db, user, event_id, *MANAGE))
    row = db.get(TaskDependency, (after, before))
    task = get_or_404(db, Task, after, "task", event_id=e.id)
    if row is None:
        raise not_found("link")
    db.delete(row)
    e.graph_version += 1
    record(db, "task", task, f"“{task.title}” no longer waits for “{db.get(Task, before).title}”",
           actor_id=user.id, event_id=e.id)
    db.commit()
    return {"graph_version": e.graph_version}


class NewTeam(BaseModel):
    name: str = Field(min_length=2, max_length=40)


@router.post("/{event_id}/teams", status_code=201)
def add_team(event_id: int, body: NewTeam, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    t = EventTeam(event_id=e.id, name=body.name)
    db.add(t)
    db.commit()
    return {"id": t.id, "name": t.name}


# ---- crew

@router.get("/{event_id}/crew")
def crew_board(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *INSIDE)
    manager = event_role(db, user, e) in MANAGE
    rows = db.scalars(select(Assignment).join(Task).where(
        Task.event_id == e.id, Assignment.status.in_(("proposed", *ASSIGNMENT_HOLDS, "completed", "no_show")))
        .order_by(Assignment.starts_at)).all()
    swaps = db.scalars(select(SwapRequest).join(Assignment).join(Task).where(
        Task.event_id == e.id, SwapRequest.status.in_(("asked", "agreed")))).all() if manager else []
    who = names(db, [s.to_user_id for s in swaps])
    return {
        # Everyone who could be asked, with the hours they said they're free. Organisers only.
        "people": [{"id": p.id, "name": p.name, "max_hours": p.max_hours,
                    "free": [{"starts_at": s.starts_at, "ends_at": s.ends_at} for s in p.availability]}
                   for p in crew.load_people(db, e) if p.eligible] if manager else [],
        "assignments": [{
            "id": a.id, "task_id": a.task_id, "user_id": a.user_id, "name": a.user.name, "status": a.status,
            "starts_at": a.starts_at, "ends_at": a.ends_at, "offer_expires_at": a.offer_expires_at,
            "checked_in_at": a.checked_in_at,
            # Only organisers get the link they can paste into WhatsApp.
            "share_path": f"/t/{a.action_token}" if manager and a.status in ("offered", "accepted") else None,
        } for a in rows if manager or a.status != "proposed"],
        "swaps": [{"id": s.id, "status": s.status, "from": s.assignment.user.name, "to": who[s.to_user_id],
                   "task": s.assignment.task.title, "reason": s.reason} for s in swaps],
    }


@router.get("/{event_id}/tasks/{task_id}/candidates")
def task_candidates(event_id: int, task_id: int, user: Me, db: DB):
    t = get_or_404(db, Task, task_id, "task", event_id=event_id)
    e = need_team(db, user, event_id, t.team_id)
    can, cannot = crew.candidates(db, e, t)
    return {
        "can": [{"user_id": m.person.id, "name": m.person.name, "reasons": m.reasons} for m in can],
        "cannot": [{"user_id": p.id, "name": p.name, "reason": why} for p, why in cannot],
    }


class Offer(BaseModel):
    user_id: int
    override_reason: str = Field("", max_length=300)


@router.post("/{event_id}/tasks/{task_id}/offers", status_code=201)
def send_offer(event_id: int, task_id: int, body: Offer, user: Me, db: DB, key: Key = None):
    t = get_or_404(db, Task, task_id, "task", event_id=event_id)
    e = need_team(db, user, event_id, t.team_id)

    def work():
        a = crew.offer(db, e, t, body.user_id, actor_id=user.id, override=body.override_reason)
        if body.override_reason:
            audit(db, "skill_override", "assignment", a.id, body.override_reason, actor_id=user.id, event_id=e.id)
        return {"id": a.id, "status": a.status, "share_path": f"/t/{a.action_token}"}

    return once(db, user, key, work)


@router.post("/{event_id}/staffing/draft")
def draft_staffing(event_id: int, user: Me, db: DB, without: int = 0, save: bool = False):
    """Fill every open seat at once. `without` asks "what if this many people drop out?" and never saves."""
    e = get_event(db, user, event_id, *MANAGE)
    if save:
        planning.lock_event(db, e)
        for old in db.scalars(select(Assignment).join(Task).where(Task.event_id == e.id, Assignment.status == "proposed")):
            crew.release(db, old, actor_id=user.id)
        db.flush()
    jobs = []
    for t in db.scalars(select(Task).where(Task.event_id == e.id, Task.status.not_in(TASK_DONE), Task.ends_at > now())):
        yes, asked = crew.staffing(db, t)
        if t.people_needed > yes + asked:
            job = crew.job_for(t)
            jobs.append(job.__class__(**{**job.__dict__, "people_needed": t.people_needed - yes - asked}))
    people = crew.load_people(db, e)
    if without:  # the least-loaded people are the ones most plans lean on, so remove those first
        people = sorted(people, key=lambda p: (sum(s.hours for s in p.busy), p.id))[min(without, len(people)):]
    result = solve(jobs, people)
    by_job, by_person = {j.id: j for j in jobs}, {p.id: p for p in people}
    if save and not without:
        crew.propose(db, e, result.picks, actor_id=user.id)
        db.commit()
    return {
        "method": result.method, "people_considered": len(people), "saved": save and not without,
        "picks": [{"task_id": j, "task": by_job[j].title, "user_id": p, "name": by_person[p].name} for j, p in result.picks],
        "gaps": [{"task_id": j, "task": by_job[j].title, "missing": n} for j, n in result.gaps.items()],
    }


@router.post("/{event_id}/staffing/send")
def send_drafts(event_id: int, user: Me, db: DB):
    """Ask everyone in the draft. People who got busy since are skipped and reported, not forced."""
    e = get_event(db, user, event_id, *MANAGE)
    drafts = db.scalars(select(Assignment).join(Task).where(
        Task.event_id == e.id, Assignment.status == "proposed").order_by(Assignment.id)).all()
    sent, skipped = 0, []
    for a in drafts:
        try:
            with db.begin_nested():
                crew.offer(db, e, a.task, a.user_id, actor_id=user.id)
            sent += 1
        except AppError as exc:
            skipped.append({"name": a.user.name, "task": a.task.title, "reason": exc.message})
    db.commit()
    return {"sent": sent, "skipped": skipped}


@router.delete("/{event_id}/assignments/{assignment_id}")
def remove_assignment(event_id: int, assignment_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    a = get_or_404(db, Assignment, assignment_id, "assignment")
    if a.task.event_id != e.id:
        raise not_found("assignment")
    was = a.status
    crew.release(db, a, actor_id=user.id)
    if was != "proposed":
        tell(db, [a.user_id], f"You're off “{a.task.title}”", link="/me", event_id=e.id)
    recovery.after_answer(db, a, actor_id=user.id)
    db.commit()
    return {"ok": True}


@router.get("/{event_id}/open-jobs")
def open_jobs(event_id: int, user: Me, db: DB):
    """Small jobs anyone suitable can pick up themselves."""
    e = get_event(db, user, event_id)
    out = []
    for t in db.scalars(select(Task).where(Task.event_id == e.id, Task.is_micro, Task.status.not_in(TASK_DONE),
                                           Task.ends_at > now()).order_by(Task.starts_at)):
        yes, asked = crew.staffing(db, t)
        if yes + asked < t.people_needed:
            out.append({**task_out(t, yes, asked), "why_not": crew.why_person_cannot(db, e, user.id, crew.job_for(t))})
    return out


@router.post("/{event_id}/open-jobs/{task_id}/take", status_code=201)
def take_job(event_id: int, task_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id)
    a = crew.pick_up_micro(db, e, get_or_404(db, Task, task_id, "job", event_id=e.id), user)
    db.commit()
    return {"id": a.id, "status": a.status}


# ---- venues and equipment

def resource_out(r: Resource, db) -> dict:
    return {"id": r.id, "name": r.name, "kind": r.kind, "category": r.category, "capacity": r.capacity,
            "location": r.location, "status": r.status,
            "owner": db.get(Club, r.owner_club_id).name if r.owner_club_id else "Campus"}


@router.get("/{event_id}/resources")
def event_resources(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *INSIDE)
    rows = db.scalars(select(Booking).where(Booking.event_id == e.id, Booking.status.in_(
        ("requested", "confirmed", "rejected"))).order_by(Booking.starts_at)).all()
    everything = db.scalars(select(Resource).where(Resource.institution_id == e.institution_id).order_by(
        Resource.kind.desc(), Resource.name)).all()
    return {
        "bookings": [{"id": b.id, "status": b.status, "starts_at": b.starts_at, "ends_at": b.ends_at,
                      "task_id": b.task_id, "resource": resource_out(b.resource, db)} for b in rows],
        "resources": [resource_out(r, db) for r in everything],
        "busy": busy_slots(db, e),
        "watch": pressure(db, e),
    }


def busy_slots(db, e: Event) -> list[dict]:
    """Who has what around this event, so people pick a free slot instead of finding out by being refused."""
    margin = timedelta(hours=6)
    rows = db.execute(select(Booking, Event.id, Club.name).join(Event, Event.id == Booking.event_id).join(
        Club, Club.id == Event.club_id).join(Resource, Resource.id == Booking.resource_id).where(
        Resource.institution_id == e.institution_id, Booking.status.in_(("requested", "confirmed")),
        Booking.starts_at < e.ends_at + margin, Booking.ends_at > e.starts_at - margin).order_by(Booking.starts_at)).all()
    return [{"id": b.id, "resource_id": b.resource_id, "starts_at": b.starts_at, "ends_at": b.ends_at,
             "club": club, "mine": event_id == e.id, "status": b.status} for b, event_id, club in rows]


def pressure(db, e: Event) -> list[dict]:
    """Kinds of equipment this event uses that other events have mostly taken during the same hours."""
    out = []
    used = db.scalars(select(Resource.category).join(Booking).where(
        Booking.event_id == e.id, Booking.status.in_(("requested", "confirmed"))).distinct())
    for category in used:
        total = db.scalar(select(func.count()).select_from(Resource).where(
            Resource.category == category, Resource.status == "ok", Resource.institution_id == e.institution_id))
        taken = db.scalar(select(func.count(func.distinct(Booking.resource_id))).join(Resource).where(
            Resource.category == category, Booking.status == "confirmed", Resource.status == "ok",
            Booking.starts_at < e.ends_at, Booking.ends_at > e.starts_at))
        if taken >= total:
            out.append({"category": category, "text": f"All {total} working {category.replace('_', ' ')} items are booked "
                        "at some point during your event, so there may be no spare."})
    return out


class NewBooking(BaseModel):
    resource_id: int
    starts_at: datetime
    ends_at: datetime
    task_id: int | None = None


@router.post("/{event_id}/bookings", status_code=201)
def add_booking(event_id: int, body: NewBooking, user: Me, db: DB, key: Key = None):
    e = get_event(db, user, event_id, *MANAGE)
    if body.ends_at <= body.starts_at:
        raise invalid("The booking has to end after it starts.")
    if e.status in ("closed", "cancelled"):
        raise conflict("event_over", "This event is over.")
    r = get_or_404(db, Resource, body.resource_id, "item", institution_id=e.institution_id)
    if body.task_id:
        get_or_404(db, Task, body.task_id, "task", event_id=e.id)

    def work():
        b = bookings.book(db, e, r, body.starts_at, body.ends_at, actor_id=user.id, task_id=body.task_id)
        return {"id": b.id, "status": b.status}

    return once(db, user, key, work)


@router.delete("/{event_id}/bookings/{booking_id}")
def cancel_booking(event_id: int, booking_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    b = get_or_404(db, Booking, booking_id, "booking", event_id=e.id)
    bookings.cancel(db, b, actor_id=user.id)
    recovery.after_booking(db, b, actor_id=user.id)
    db.commit()
    return {"ok": True}


bookings_router = APIRouter(prefix="/bookings", tags=["bookings"])


class BookingAnswer(BaseModel):
    approve: bool


@bookings_router.post("/{booking_id}/decide")
def decide_booking(booking_id: int, body: BookingAnswer, user: Me, db: DB):
    b = get_or_404(db, Booking, booking_id, "booking")
    if b.resource.owner_club_id is None:
        raise not_found("request")
    need_club(db, user, b.resource.owner_club_id, "lead")
    bookings.decide(db, b, body.approve, actor_id=user.id)
    db.commit()
    return {"status": b.status}


class AdminMove(BaseModel):
    reason: str = Field(min_length=5, max_length=300)


@bookings_router.post("/{booking_id}/override")
def override_booking(booking_id: int, body: AdminMove, user: Me, db: DB):
    """A campus administrator frees a slot, e.g. for an exam. Always with a reason, always on the record."""
    if user.campus_role != "admin":
        raise forbidden("Only a campus administrator can do that.")
    b = get_or_404(db, Booking, booking_id, "booking")
    e = db.get(Event, b.event_id)
    bookings.cancel(db, b, actor_id=user.id)
    audit(db, "booking_override", "booking", b.id, body.reason, actor_id=user.id, event_id=e.id)
    tell(db, crew.organisers(db, e), f"{b.resource.name} was taken back by the campus office", body.reason,
         link=f"/events/{e.id}/resources", event_id=e.id, needs_ack=True)
    db.commit()
    return {"ok": True}


class ResourceStatus(BaseModel):
    status: Literal["ok", "out_of_service"]


@router.post("/{event_id}/resources/{resource_id}/status")
def set_resource_status(event_id: int, resource_id: int, body: ResourceStatus, user: Me, db: DB):
    """Mark something as working again. Breaking it goes through an incident, so people hear about it."""
    e = get_event(db, user, event_id, *MANAGE)
    r = get_or_404(db, Resource, resource_id, "item", institution_id=e.institution_id)
    if r.owner_club_id and club_role(db, user, r.owner_club_id) not in ("president", "lead") and user.campus_role != "admin":
        raise forbidden("Its owner has to say it works again.")
    if body.status != "ok":
        raise invalid("Report a problem instead, so everyone who booked it is told.")
    if r.status != "ok":
        kit.report(db, r, "repaired", "", by=user)
    audit(db, "resource_restored", "resource", r.id, r.name, actor_id=user.id, event_id=e.id)
    db.commit()
    return {"ok": True}


# ---- run of show

@router.get("/{event_id}/schedule")
def run_of_show(event_id: int, db: DB, user: MaybeMe):
    e = get_event(db, user, event_id)
    if e.status in ("draft", "proposed", "cancelled") and event_role(db, user, e) == "guest":
        raise not_found("event")
    ready = {r["id"]: r for r in planning.stage_readiness(db, e)}
    inside = event_role(db, user, e) != "guest"
    return [{"id": i.id, "title": i.title, "speaker": i.speaker, "status": i.status, "starts_at": i.starts_at,
             "ends_at": i.ends_at, "venue": db.get(Resource, i.resource_id).name if i.resource_id else None,
             "resource_id": i.resource_id, "task_id": i.task_id, **({"readiness": ready[i.id]} if inside else {})}
            for i in db.scalars(select(RunItem).where(RunItem.event_id == e.id).order_by(RunItem.starts_at))]


class RunItemIn(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    speaker: str = Field("", max_length=80)
    resource_id: int | None = None
    task_id: int | None = None
    starts_at: datetime
    ends_at: datetime


@router.post("/{event_id}/schedule", status_code=201)
def add_run_item(event_id: int, body: RunItemIn, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    if body.ends_at <= body.starts_at:
        raise invalid("It has to end after it starts.")
    if body.resource_id:
        clash = db.scalar(select(RunItem.title).where(
            RunItem.event_id == e.id, RunItem.resource_id == body.resource_id, RunItem.status != "cancelled",
            RunItem.starts_at < body.ends_at, RunItem.ends_at > body.starts_at))
        if clash:
            raise conflict("venue_clash", f"“{clash}” is in that room then.")
    if body.task_id:
        get_or_404(db, Task, body.task_id, "task", event_id=e.id)
    item = RunItem(event_id=e.id, **body.model_dump())
    db.add(item)
    record(db, "run_item", item, f"Scheduled “{item.title}”", actor_id=user.id, event_id=e.id, to_state="scheduled")
    db.commit()
    return {"id": item.id}


class Shift(BaseModel):
    minutes: int = Field(ge=5, le=240)
    apply: bool = False


@router.post("/{event_id}/schedule/{item_id}/shift")
def shift_item(event_id: int, item_id: int, body: Shift, user: Me, db: DB):
    """Preview, then apply, a delay. Later items in the same room slide only as far as they must."""
    e = planning.lock_event(db, get_event(db, user, event_id, *MANAGE))
    item = get_or_404(db, RunItem, item_id, "item", event_id=e.id)
    if item.status != "scheduled":
        raise conflict("already_started", "This has already started or finished.")
    moves = schedule.push(recovery._items(db, e), item_id, body.minutes)
    fits, extra = recovery._fits_booking(db, e, item, moves)
    if body.apply:
        if not fits:
            raise conflict("room_taken", "Someone else has the room after you, so this doesn't fit.")
        from ..models import RecoveryAction

        for kind, params in [*extra, ("move_items", {"moves": [
                {"id": m.id, "starts_at": m.new_start.isoformat(), "ends_at": m.new_end.isoformat()} for m in moves]})]:
            recovery.ACTIONS[kind](db, e, RecoveryAction(kind=kind, params=params), user.id, None)
        db.commit()
    return {"fits": fits, "extends_booking": bool(extra), "applied": body.apply,
            "moves": [{"id": m.id, "title": m.title, "from": m.old_start, "to": m.new_start, "minutes": m.minutes} for m in moves]}


class ItemStatus(BaseModel):
    status: Literal["live", "done", "cancelled"]


@router.post("/{event_id}/schedule/{item_id}/status")
def set_item_status(event_id: int, item_id: int, body: ItemStatus, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    item = get_or_404(db, RunItem, item_id, "item", event_id=e.id)
    # People forget to press start, and tick the wrong line, so a tick can go straight on and come off again.
    allowed = {"scheduled": ("live", "done", "cancelled"), "live": ("done",), "done": ("live",)}
    if body.status not in allowed.get(item.status, ()):
        raise conflict("illegal_change", f"This is {item.status}, so it can't become {body.status}.")
    was, item.status = item.status, body.status
    record(db, "run_item", item, f"“{item.title}” is {body.status}", actor_id=user.id, event_id=e.id, from_state=was)
    db.commit()
    return {"ok": True}


# ---- map

@router.get("/{event_id}/map")
def event_map(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *INSIDE)
    who = names(db, db.scalars(select(Zone.crowd_reported_by).where(Zone.event_id == e.id)))
    out = []
    for z in db.scalars(select(Zone).where(Zone.event_id == e.id).order_by(Zone.id)):
        problems = db.scalars(select(Incident.title).where(
            Incident.event_id == e.id, Incident.resource_id == z.resource_id, Incident.status.not_in(INCIDENT_CLOSED))
        ).all() if z.resource_id else []
        playing = db.scalar(select(RunItem.title).where(
            RunItem.event_id == e.id, RunItem.resource_id == z.resource_id, RunItem.status.in_(("live", "scheduled")),
            RunItem.ends_at > now()).order_by(RunItem.starts_at)) if z.resource_id else None
        out.append({"id": z.id, "name": z.name, "kind": z.kind, "x": z.x, "y": z.y, "w": z.w, "h": z.h,
                    "resource_id": z.resource_id, "next": playing, "problems": problems,
                    "crowd": {"count": z.crowd_count, "capacity": z.crowd_capacity, "at": z.crowd_reported_at,
                              "by": who.get(z.crowd_reported_by)} if z.crowd_capacity else None})
    return out


class ZoneIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    kind: Literal["stage", "room", "desk", "gate", "food", "help"] = "room"
    x: int = Field(ge=0, le=100)
    y: int = Field(ge=0, le=100)
    w: int = Field(20, ge=5, le=100)
    h: int = Field(15, ge=5, le=100)
    resource_id: int | None = None
    crowd_capacity: int | None = Field(None, ge=1)


@router.post("/{event_id}/map", status_code=201)
def add_zone(event_id: int, body: ZoneIn, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    z = Zone(event_id=e.id, **body.model_dump())
    db.add(z)
    db.commit()
    return {"id": z.id}


class ZoneMove(BaseModel):
    x: int = Field(ge=0, le=100)
    y: int = Field(ge=0, le=100)


@router.patch("/{event_id}/map/{zone_id}")
def move_zone(event_id: int, zone_id: int, body: ZoneMove, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    z = get_or_404(db, Zone, zone_id, "zone", event_id=e.id)
    z.x, z.y = body.x, body.y
    db.commit()
    return {"ok": True}


class Crowd(BaseModel):
    count: int = Field(ge=0, le=50000)


@router.post("/{event_id}/map/{zone_id}/crowd")
def report_crowd(event_id: int, zone_id: int, body: Crowd, user: Me, db: DB):
    e = get_event(db, user, event_id, "lead", "organiser", "crew")
    z = get_or_404(db, Zone, zone_id, "zone", event_id=e.id)
    if not z.crowd_capacity:
        raise invalid("This zone doesn't track a crowd.")
    z.crowd_count, z.crowd_reported_at, z.crowd_reported_by = body.count, now(), user.id
    if body.count >= z.crowd_capacity * 0.9:
        tell(db, crew.organisers(db, e), f"{z.name} is nearly full", f"{body.count} of {z.crowd_capacity}, counted by {user.name}",
             link=f"/events/{e.id}/map", event_id=e.id, needs_ack=True)
    db.commit()
    return {"ok": True}


# ---- command centre and what-if

@router.get("/{event_id}/overview")
def command_centre(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *INSIDE)
    incidents = db.scalars(select(Incident).where(
        Incident.event_id == e.id, Incident.status.not_in(INCIDENT_CLOSED)).order_by(Incident.id.desc())).all()
    needed, yes = 0, 0
    for t in db.scalars(select(Task).where(Task.event_id == e.id, Task.status.not_in(TASK_DONE))):
        needed += t.people_needed
        yes += min(t.people_needed, crew.staffing(db, t)[0])
    here = db.scalar(select(func.count()).select_from(Assignment).join(Task).where(
        Task.event_id == e.id, Assignment.status == "active"))
    feed = db.scalars(select(StateTransition).where(StateTransition.event_id == e.id).order_by(
        StateTransition.id.desc()).limit(15)).all()
    who = names(db, [f.actor_id for f in feed])
    return {
        "event": event_out(db, e, user), "readiness": planning.readiness(db, e), "now": now(),
        "can_approve_recovery": may_approve_recovery(db, user, e),
        "crew": {"needed": needed, "confirmed": yes, "checked_in": here},
        "incidents": [{"id": i.id, "title": i.title, "severity": i.severity, "status": i.status} for i in incidents],
        "feed": [{"id": f.id, "at": f.at, "summary": f.summary, "actor": who.get(f.actor_id, "Cleo")} for f in feed],
        "chaos": settings.demo_mode,
    }


class WhatIf(BaseModel):
    task_id: int
    delay_minutes: int | None = Field(None, ge=1, le=1440)  # empty = never gets done


@router.post("/{event_id}/what-if")
def what_if(event_id: int, body: WhatIf, user: Me, db: DB):
    """Nothing is saved. Works on real events, unlike Chaos Lab."""
    e = get_event(db, user, event_id, *INSIDE)
    get_or_404(db, Task, body.task_id, "task", event_id=e.id)
    nodes, edges = planning.load_graph(db, e.id)
    delay = timedelta(minutes=body.delay_minutes) if body.delay_minutes else None
    titles = {n.id: n.title for n in nodes}
    return [{"task_id": i.task_id, "title": titles[i.task_id], "effect": i.effect, "path": i.path, "reason": i.reason}
            for i in blast_radius(nodes, edges, {body.task_id: delay}).values()]
