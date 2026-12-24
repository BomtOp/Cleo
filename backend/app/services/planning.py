"""Tasks, dependencies and readiness for one event."""
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..core.db import now
from ..core.errors import conflict, forbidden, invalid
from ..core.history import ASSIGNMENT_HOLDS, ASSIGNMENT_ON, INCIDENT_CLOSED, TASK_DONE, audit, move, record
from ..engine.graph import Edge, Node, cycle_if_added, unmet
from ..models import Assignment, Booking, Event, Incident, Paper, RunItem, Task, TaskDependency
from . import crew
from .notify import tell


def load_graph(db: Session, event_id: int) -> tuple[list[Node], list[Edge]]:
    nodes = [Node(t.id, t.title, t.status, t.starts_at, t.ends_at, t.criticality)
             for t in db.scalars(select(Task).where(Task.event_id == event_id))]
    edges = [Edge(d.depends_on_id, d.task_id, d.kind) for d in db.scalars(
        select(TaskDependency).join(Task, Task.id == TaskDependency.task_id).where(Task.event_id == event_id))]
    return nodes, edges


def lock_event(db: Session, event: Event) -> Event:
    """Graph edits and recoveries take this lock, so they happen one at a time per event."""
    db.refresh(event, with_for_update=True)
    return event


def link(db: Session, event: Event, before: Task, after: Task, kind: str, *, actor_id: int) -> None:
    # Without the lock, two people could each add half of a loop at the same moment.
    lock_event(db, event)
    if before.event_id != event.id or after.event_id != event.id:
        raise invalid("Both tasks have to be in this event.")
    if before.id == after.id:
        raise invalid("A task can't wait for itself.")
    nodes, edges = load_graph(db, event.id)
    if any(e.before == before.id and e.after == after.id for e in edges):
        raise conflict("already_linked", "Those tasks are already linked.")
    if loop := cycle_if_added(edges, before.id, after.id):
        titles = {n.id: n.title for n in nodes}
        raise conflict("cycle", "That would make a loop: " + " → ".join([titles[i] for i in loop] + [after.title]),
                       path=loop)
    db.add(TaskDependency(task_id=after.id, depends_on_id=before.id, kind=kind))
    event.graph_version += 1
    record(db, "task", after, f"“{after.title}” now {'waits for' if kind == 'hard' else 'prefers to follow'} "
           f"“{before.title}”", actor_id=actor_id, event_id=event.id)


def change_status(
    db: Session, event: Event, task: Task, to: str, *, actor_id: int, manager: bool, reason: str = "",
    cause: str | None = None,
) -> Task:
    """Every status change a person makes goes through here, online or from the offline queue."""
    db.refresh(task, with_for_update=True)
    mine = db.scalar(select(Assignment).where(
        Assignment.task_id == task.id, Assignment.user_id == actor_id, Assignment.status.in_(ASSIGNMENT_ON)))
    if not manager and (mine is None or to not in ("in_progress", "blocked", "completed")):
        raise forbidden("Only the people on this task, or an organiser, can update it.")
    if to in ("blocked", "waived", "cancelled", "reopened") and not reason:
        raise invalid("Say why, so the rest of the team knows.")
    if to in ("in_progress", "completed"):
        nodes, edges = load_graph(db, event.id)
        waiting = unmet(task.id, {n.id: n for n in nodes}, edges)
        if waiting and not (manager and reason):
            names = ", ".join(f"“{n.title}”" for n in waiting)
            raise conflict("waiting_on", f"This is waiting for {names}.", tasks=[n.id for n in waiting])
        if waiting:
            audit(db, "started_early", "task", task.id, reason, actor_id=actor_id, event_id=event.id)
    said = {"in_progress": "started", "completed": "is done", "blocked": f"is blocked: {reason}",
            "waived": f"was waived: {reason}", "cancelled": f"was cancelled: {reason}",
            "reopened": f"was reopened: {reason}", "ready": "is ready again"}.get(to, f"is {to}")
    move(db, "task", task, to, f"“{task.title}” {said}", actor_id=actor_id, event_id=event.id, cause=cause)
    task.blocked_reason = reason if to == "blocked" else ""
    task.completed_at = now() if to == "completed" else None
    live = db.scalars(select(Assignment).where(
        Assignment.task_id == task.id, Assignment.status.in_((*ASSIGNMENT_HOLDS, "proposed")))).all()
    if to == "completed":
        for a in live:
            if a.status == "accepted":  # they did the work without tapping check-in
                move(db, "assignment", a, "active", f"{a.user.name} was on “{task.title}”", actor_id=actor_id,
                     event_id=event.id)
            move(db, "assignment", a, "completed" if a.status == "active" else "cancelled",
                 f"{a.user.name} finished “{task.title}”" if a.status == "active"
                 else f"{a.user.name} wasn't needed for “{task.title}”", actor_id=actor_id, event_id=event.id)
        unlocked(db, event, task)
    elif to in ("waived", "cancelled"):
        for a in live:
            crew.release(db, a, actor_id=actor_id)
            tell(db, [a.user_id], f"You're off “{task.title}”", reason, event_id=event.id, link="/me")
    elif to == "blocked":
        tell(db, crew.organisers(db, event) - {actor_id}, f"“{task.title}” is blocked", reason,
             link=f"/events/{event.id}", event_id=event.id)
    elif to == "reopened":
        move(db, "task", task, "ready", f"“{task.title}” is ready again", actor_id=actor_id, event_id=event.id)
        crew.sync_task_status(db, task, actor_id=actor_id)
    return task


def unlocked(db: Session, event: Event, done: Task) -> None:
    """Tell people whose task was only waiting for this one."""
    db.flush()
    nodes, edges = load_graph(db, event.id)
    by_id = {n.id: n for n in nodes}
    for edge in edges:
        if edge.before == done.id and by_id[edge.after].status not in TASK_DONE and not unmet(edge.after, by_id, edges):
            people = db.scalars(select(Assignment.user_id).where(
                Assignment.task_id == edge.after, Assignment.status.in_(ASSIGNMENT_ON)))
            tell(db, people, f"“{by_id[edge.after].title}” can start now", f"“{done.title}” is done.",
                 link="/me", event_id=event.id)


def move_task(db: Session, event: Event, task: Task, starts_at: datetime, ends_at: datetime, *,
              actor_id: int, cause: str | None = None) -> None:
    """Move a task and everyone on it. If someone is busy at the new time, the constraint stops it."""
    task.starts_at, task.ends_at = starts_at, ends_at
    task.version += 1
    event.graph_version += 1
    for a in db.scalars(select(Assignment).where(
            Assignment.task_id == task.id, Assignment.status.in_((*ASSIGNMENT_HOLDS, "proposed")))):
        a.starts_at, a.ends_at = starts_at, ends_at
        tell(db, [a.user_id], f"“{task.title}” moved", f"It now starts at {starts_at.isoformat()}", link="/me",
             event_id=event.id, needs_ack=True)
    record(db, "task", task, f"“{task.title}” moved to a new time", actor_id=actor_id, event_id=event.id, cause=cause)
    db.flush()


CRITICAL_WEIGHT = {"low": 1, "normal": 2, "high": 4, "critical": 8}


def readiness(db: Session, event: Event) -> dict:
    """A score made only of checks you can see. Each open check says what would fix it."""
    checks = []

    def check(ok: bool, weight: int, text: str, link: str) -> None:
        checks.append({"ok": ok, "weight": weight, "text": text, "link": link})

    nodes, edges = load_graph(db, event.id)
    by_id = {n.id: n for n in nodes}
    tasks = [t for t in db.scalars(select(Task).where(Task.event_id == event.id).order_by(Task.starts_at))
             if t.status != "cancelled"]
    yes = dict(db.execute(
        select(Assignment.task_id, func.count()).join(Task, Task.id == Assignment.task_id)
        .where(Task.event_id == event.id, Assignment.status.in_(ASSIGNMENT_ON)).group_by(Assignment.task_id)).all())
    current = now()
    base = f"/events/{event.id}"
    check(event.status in ("approved", "live", "wrap_up", "closed"), 8,
          "The event is approved" if event.status not in ("draft", "proposed") else "The event isn't approved yet", base)
    if not tasks:
        check(False, 8, "There's no plan yet", f"{base}/plan")
    for t in tasks:
        weight = CRITICAL_WEIGHT[t.criticality]
        if t.status in TASK_DONE:
            check(True, weight, f"“{t.title}” is {t.status}", f"{base}/plan")
        elif t.status == "blocked":
            check(False, weight * 2, f"“{t.title}” is blocked: {t.blocked_reason}", f"{base}/plan")
        elif yes.get(t.id, 0) < t.people_needed:
            short = t.people_needed - yes.get(t.id, 0)
            check(False, weight, f"“{t.title}” needs {short} more {'person' if short == 1 else 'people'}", f"{base}/crew")
        elif t.ends_at < current and event.status == "live":
            check(False, weight, f"“{t.title}” should be finished by now", f"{base}/plan")
        else:
            waiting = [n for n in unmet(t.id, by_id, edges) if n.status == "blocked"]
            check(not waiting, weight, f"“{t.title}” is stuck behind “{waiting[0].title}”" if waiting
                  else f"“{t.title}” is on track", f"{base}/plan")
    for b in db.scalars(select(Booking).where(Booking.event_id == event.id, Booking.status.in_(
            ("requested", "confirmed")))):
        good = b.status == "confirmed" and b.resource.status == "ok"
        text = (f"{b.resource.name} is booked" if good else f"{b.resource.name} is out of service"
                if b.resource.status != "ok" else f"{b.resource.name} is waiting for its owner's yes")
        check(good, 4, text, f"{base}/resources")
    for i in db.scalars(select(Incident).where(
            Incident.event_id == event.id, Incident.status.not_in(INCIDENT_CLOSED))):
        check(False, 6, f"Open problem: {i.title}", f"{base}/incidents/{i.id}")
    total = sum(c["weight"] for c in checks) or 1
    return {
        "score": round(100 * sum(c["weight"] for c in checks if c["ok"]) / total),
        "open": sorted((c for c in checks if not c["ok"]), key=lambda c: -c["weight"]),
        "passed": [c for c in checks if c["ok"]],
    }


def stage_readiness(db: Session, event: Event) -> list[dict]:
    """For each run-of-show item: is its room fine, and is the task it needs done?"""
    out = []
    for item in db.scalars(select(RunItem).where(RunItem.event_id == event.id).order_by(RunItem.starts_at)):
        needs = db.get(Task, item.task_id) if item.task_id else None
        done = needs is None or needs.status in TASK_DONE
        late = item.status == "scheduled" and item.starts_at < now() + timedelta(minutes=10)
        out.append({"id": item.id, "ready": done, "waiting_for": None if done else needs.title,
                    "urgent": late and not done})
    return out
