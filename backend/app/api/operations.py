"""The live side: shifts, incidents, recovery, replay, notifications and offline sync."""
import asyncio
import json
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select, update
from starlette.concurrency import run_in_threadpool

from ..core.config import settings
from ..core.db import SessionLocal, now
from ..core.errors import AppError, conflict, forbidden, invalid, not_found
from ..core.history import audit, move
from ..core.idempotency import Key, once
from ..core.permissions import INSIDE, MANAGE, event_role, get_event, may_approve_recovery
from ..core.security import DB, Me
from ..models import (
    Assignment,
    AuditRecord,
    Event,
    IdempotencyKey,
    Incident,
    Notification,
    RecoveryPlan,
    RunItem,
    StateTransition,
    SwapRequest,
    SyncConflict,
    Task,
    User,
)
from ..services import crew, planning, recovery
from ..services.alerts import confirm
from ..services.notify import tell
from .clubs import get_or_404, names
from .identity import shift_out

router = APIRouter(tags=["operations"])


# ---- my shifts

class Answer(BaseModel):
    accept: bool


def _my_assignment(db, user: User, assignment_id: int) -> Assignment:
    return get_or_404(db, Assignment, assignment_id, "shift", user_id=user.id)


@router.post("/shifts/{assignment_id}/answer")
def answer_shift(assignment_id: int, body: Answer, user: Me, db: DB):
    a = crew.answer(db, _my_assignment(db, user, assignment_id), body.accept, actor_id=user.id)
    db.commit()
    return shift_out(db, a)


@router.post("/shifts/{assignment_id}/check-in")
def shift_check_in(assignment_id: int, user: Me, db: DB):
    a = crew.check_in(db, _my_assignment(db, user, assignment_id), actor_id=user.id)
    db.commit()
    return shift_out(db, a)


@router.post("/events/{event_id}/assignments/{assignment_id}/check-in")
def organiser_check_in(event_id: int, assignment_id: int, user: Me, db: DB):
    """For volunteers who are standing right there but don't use the app."""
    e = get_event(db, user, event_id, *MANAGE)
    a = get_or_404(db, Assignment, assignment_id, "shift")
    if a.task.event_id != e.id:
        raise not_found("shift")
    crew.check_in(db, a, actor_id=user.id)
    db.commit()
    return {"ok": True}


# Links that work without signing in: the token is the permission, for this one shift only.

@router.get("/t/{token}")
def open_link(token: str, db: DB):
    a = _by_token(db, token)
    return {**shift_out(db, a), "name": a.user.name.split()[0]}


@router.post("/t/{token}/answer")
def answer_link(token: str, body: Answer, db: DB):
    a = _by_token(db, token)
    crew.answer(db, a, body.accept, actor_id=a.user_id)
    db.commit()
    return {**shift_out(db, a), "name": a.user.name.split()[0]}


@router.post("/t/{token}/check-in")
def check_in_link(token: str, db: DB):
    a = _by_token(db, token)
    crew.check_in(db, a, actor_id=a.user_id)
    db.commit()
    return {**shift_out(db, a), "name": a.user.name.split()[0]}


def _by_token(db, token: str) -> Assignment:
    a = db.scalar(select(Assignment).where(Assignment.action_token == token))
    if a is None or a.status == "proposed" or a.ends_at < now() - timedelta(days=1):
        raise not_found("shift. The link may be old")
    return a


# ---- swaps

class NewSwap(BaseModel):
    to_user_id: int
    reason: str = Field("", max_length=300)


@router.post("/shifts/{assignment_id}/swap", status_code=201)
def ask_swap(assignment_id: int, body: NewSwap, user: Me, db: DB):
    a = _my_assignment(db, user, assignment_id)
    if a.status != "accepted":
        raise conflict("not_swappable", "You can only swap a shift you've said yes to and haven't started.")
    e = db.get(Event, a.task.event_id)
    if problem := crew.why_person_cannot(db, e, body.to_user_id, crew.job_for(a.task)):
        raise conflict("not_suitable", f"They can't take it: {problem[0].lower()}{problem[1:]}.")
    if db.scalar(select(SwapRequest.id).where(SwapRequest.assignment_id == a.id, SwapRequest.status.in_(("asked", "agreed")))):
        raise conflict("already_asked", "You've already asked someone. Wait for their answer.")
    s = SwapRequest(assignment_id=a.id, **body.model_dump())
    db.add(s)
    tell(db, [body.to_user_id], f"{user.name} asks: can you take “{a.task.title}”?", body.reason, link="/me",
         event_id=e.id, needs_ack=True)
    db.commit()
    return {"id": s.id, "status": s.status}


@router.get("/me/swaps")
def my_swaps(user: Me, db: DB):
    rows = db.scalars(select(SwapRequest).where(SwapRequest.to_user_id == user.id, SwapRequest.status == "asked"))
    return [{"id": s.id, "from": s.assignment.user.name, "reason": s.reason, "task": s.assignment.task.title,
             "starts_at": s.assignment.starts_at, "ends_at": s.assignment.ends_at} for s in rows]


@router.post("/swaps/{swap_id}/answer")
def answer_swap(swap_id: int, body: Answer, user: Me, db: DB):
    s = db.get(SwapRequest, swap_id, with_for_update=True)
    if s is None or s.to_user_id != user.id:
        raise not_found("swap")
    if s.status != "asked":
        raise conflict("already_decided", f"This swap is already {s.status}.")
    s.status = "agreed" if body.accept else "declined"
    e = db.get(Event, s.assignment.task.event_id)
    if body.accept:
        tell(db, crew.organisers(db, e), f"Swap to approve: {s.assignment.user.name} to {user.name}",
             s.assignment.task.title, link=f"/events/{e.id}/crew", event_id=e.id, needs_ack=True)
    else:
        tell(db, [s.assignment.user_id], f"{user.name} can't take “{s.assignment.task.title}”", link="/me", event_id=e.id)
    db.commit()
    return {"status": s.status}


@router.post("/swaps/{swap_id}/decide")
def decide_swap(swap_id: int, body: Answer, user: Me, db: DB):
    s = db.get(SwapRequest, swap_id, with_for_update=True)
    if s is None:
        raise not_found("swap")
    a = s.assignment
    e = get_event(db, user, a.task.event_id, *MANAGE)
    if s.status != "agreed":
        raise conflict("already_decided", f"This swap is {s.status}.")
    if not body.accept:
        s.status = "rejected"
    elif a.status != "accepted" or crew.why_person_cannot(db, e, s.to_user_id, crew.job_for(a.task)):
        s.status = "stale"
        db.commit()
        raise conflict("swap_stale", "Things changed since they agreed, so this swap no longer works.")
    else:
        crew.release(db, a, actor_id=user.id)
        db.flush()
        new = crew.offer(db, e, a.task, s.to_user_id, actor_id=user.id)
        crew.answer(db, new, True, actor_id=s.to_user_id)  # they already said yes
        s.status = "approved"
    tell(db, [a.user_id, s.to_user_id], f"Swap {s.status}: “{a.task.title}”", link="/me", event_id=e.id)
    db.commit()
    return {"status": s.status}


# ---- incidents and recovery

class NewIncident(BaseModel):
    kind: Literal["no_show", "equipment_down", "venue_closed", "speaker_delay", "gate_overflow", "other"]
    title: str = Field(min_length=3, max_length=160)
    description: str = Field("", max_length=1000)
    severity: Literal["low", "medium", "high", "critical"] = "medium"
    task_id: int | None = None
    assignment_id: int | None = None
    resource_id: int | None = None
    run_item_id: int | None = None
    delay_minutes: int | None = Field(None, ge=5, le=240)


@router.post("/events/{event_id}/incidents", status_code=201)
def report_incident(event_id: int, body: NewIncident, user: Me, db: DB, key: Key = None):
    e = get_event(db, user, event_id, *INSIDE)
    trusted = event_role(db, user, e) in MANAGE

    def work():
        i = recovery.report(db, e, body.model_dump(), actor_id=user.id, trusted=trusted)
        return {"id": i.id, "status": i.status, "duplicate_of": i.duplicate_of}

    return once(db, user, key, work)


@router.get("/events/{event_id}/incidents")
def list_incidents(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *INSIDE)
    rows = db.scalars(select(Incident).where(Incident.event_id == e.id).order_by(Incident.id.desc())).all()
    return [{"id": i.id, "kind": i.kind, "title": i.title, "severity": i.severity, "status": i.status,
             "is_simulation": i.is_simulation, "created_at": i.created_at, "duplicate_of": i.duplicate_of} for i in rows]


def _incident(db, user: User, incident_id: int, *roles: str) -> tuple[Incident, Event]:
    i = get_or_404(db, Incident, incident_id, "problem")
    return i, get_event(db, user, i.event_id, *roles)


def _asks(plan: RecoveryPlan) -> list[int]:
    return [a.params["user_id"] for a in plan.actions if a.kind == "offer"]


@router.get("/incidents/{incident_id}")
def incident_detail(incident_id: int, user: Me, db: DB):
    i, e = _incident(db, user, incident_id, *INSIDE)
    who = names(db, [i.reporter_id, i.owner_id, *(p.decided_by for p in i.plans)])
    asked = names(db, [u for p in i.plans for u in _asks(p)])
    hit = {x.task_id for x in i.impacts if x.effect != "safe"}
    items = db.scalars(select(RunItem).where(
        RunItem.event_id == e.id, RunItem.status == "scheduled",
        or_(RunItem.task_id.in_(hit), RunItem.id == i.run_item_id, 
            (RunItem.resource_id == i.resource_id) & (RunItem.resource_id.is_not(None)))).order_by(RunItem.starts_at))
    history = db.scalars(select(StateTransition).where(
        StateTransition.event_id == e.id, StateTransition.correlation_id == recovery.cause_of(i)).order_by(StateTransition.id))
    order = {"blocked": 0, "at_risk": 1, "safe": 2}
    return {
        "id": i.id, "event_id": e.id, "event_name": e.name, "kind": i.kind, "title": i.title, "description": i.description,
        "severity": i.severity, "status": i.status, "is_simulation": i.is_simulation, "created_at": i.created_at,
        "resolved_at": i.resolved_at, "duplicate_of": i.duplicate_of,
        "reporter": who.get(i.reporter_id, "Cleo"), "owner": who.get(i.owner_id),
        "can_manage": event_role(db, user, e) in MANAGE, "can_approve": may_approve_recovery(db, user, e),
        "impacts": [{"task_id": x.task_id, "title": db.get(Task, x.task_id).title, "effect": x.effect, "path": x.path,
                     "reason": x.reason} for x in sorted(i.impacts, key=lambda x: (order[x.effect], len(x.path)))],
        "sessions": [{"id": r.id, "title": r.title, "starts_at": r.starts_at} for r in items],
        "plans": [{"id": p.id, "rank": p.rank, "title": p.title, "status": p.status, "reasons": p.reasons,
                   "tradeoffs": p.tradeoffs, "decided_by": who.get(p.decided_by), "note": p.decision_note,
                   "waiting": any(a.status == "waiting" for a in p.actions),
                   # Who this option would ask, so a client can show the person instead of only a sentence.
                   "people": [{"id": u, "name": asked.get(u, "")} for u in _asks(p)]}
                  for p in i.plans if p.status != "stale"],
        "history": [{"id": h.id, "at": h.at, "summary": h.summary} for h in history],
    }


@router.post("/incidents/{incident_id}/confirm")
def confirm_incident(incident_id: int, user: Me, db: DB):
    i, e = _incident(db, user, incident_id, *MANAGE)
    planning.lock_event(db, e)
    db.refresh(i)
    recovery.confirm(db, e, i, actor_id=user.id)
    db.commit()
    return incident_detail(incident_id, user, db)


@router.post("/incidents/{incident_id}/refresh")
def refresh_options(incident_id: int, user: Me, db: DB):
    i, e = _incident(db, user, incident_id, *MANAGE)
    planning.lock_event(db, e)
    db.refresh(i)
    if i.status not in ("triaged", "recovery_proposed", "escalated"):
        raise conflict("nothing_to_refresh", f"This problem is {i.status}.")
    recovery.analyse(db, e, i, actor_id=user.id)
    db.commit()
    return incident_detail(incident_id, user, db)


class CloseIncident(BaseModel):
    how: Literal["resolved", "rejected", "withdrawn"]
    note: str = Field(min_length=3, max_length=300)


@router.post("/incidents/{incident_id}/close")
def close_incident(incident_id: int, body: CloseIncident, user: Me, db: DB):
    i, e = _incident(db, user, incident_id, *INSIDE)
    manager = event_role(db, user, e) in MANAGE
    if not manager and not (body.how == "withdrawn" and i.reporter_id == user.id and i.status == "reported"):
        raise forbidden("Only an organiser can close this.")
    planning.lock_event(db, e)
    db.refresh(i)
    if body.how == "resolved":
        recovery.resolve(db, e, i, f"Sorted out by hand ({body.note})", actor_id=user.id)
    else:
        words = {"rejected": "Not a real problem", "withdrawn": "Report taken back"}[body.how]
        move(db, "incident", i, body.how, f"{words}: {i.title} ({body.note})", actor_id=user.id, event_id=e.id,
             cause=recovery.cause_of(i))
        i.resolved_at = now()
    for p in i.plans:
        if p.status == "awaiting_approval":
            move(db, "recovery_plan", p, "cancelled", f"Not needed: {p.title}", actor_id=user.id, event_id=e.id,
                 cause=recovery.cause_of(i))
    db.commit()
    return incident_detail(incident_id, user, db)


class PlanDecision(BaseModel):
    approve: bool
    note: str = Field("", max_length=300)


@router.post("/recovery/{plan_id}/decide")
def decide_plan(plan_id: int, body: PlanDecision, user: Me, db: DB):
    p = get_or_404(db, RecoveryPlan, plan_id, "option")
    e = get_event(db, user, p.incident.event_id, *INSIDE)
    if not may_approve_recovery(db, user, e):
        raise forbidden("Only the event lead, or someone they've trusted with it, can approve a fix.")
    if body.approve:
        recovery.approve(db, e, p, actor_id=user.id, note=body.note)
    else:
        if not body.note:
            raise invalid("Say why it won't work.")
        recovery.reject(db, e, p, actor_id=user.id, note=body.note)
    db.commit()
    return incident_detail(p.incident_id, user, db)


# ---- chaos lab

@router.get("/chaos/scenarios")
def scenarios(_: Me):
    return [{"key": k, "label": v} for k, v in recovery.SCENARIOS.items()] if settings.demo_mode else []


@router.post("/events/{event_id}/chaos/{scenario}", status_code=201)
def run_chaos(event_id: int, scenario: str, user: Me, db: DB):
    if not settings.demo_mode or scenario not in recovery.SCENARIOS:
        raise not_found("scenario")
    e = get_event(db, user, event_id, *MANAGE)
    i = recovery.chaos(db, e, scenario, actor_id=user.id)
    db.commit()
    return {"id": i.id if not i.duplicate_of else i.duplicate_of}


@router.post("/demo/reset")
def reset_demo(user: Me, db: DB):
    if not settings.demo_mode:
        raise not_found("page")
    db.commit()
    from ..seed import reset

    reset()
    return {"ok": True}


# ---- replay and audit

@router.get("/events/{event_id}/replay")
def replay(event_id: int, user: Me, db: DB):
    """Every recorded change in order. Folding these from the top gives the state at any moment."""
    e = get_event(db, user, event_id, *INSIDE)
    rows = db.scalars(select(StateTransition).where(StateTransition.event_id == e.id).order_by(StateTransition.id)).all()
    who = names(db, [r.actor_id for r in rows])
    return {
        "tasks": [{"id": i, "title": t} for i, t in db.execute(select(Task.id, Task.title).where(
            Task.event_id == e.id).order_by(Task.starts_at, Task.id))],
        "steps": [{"id": r.id, "at": r.at, "entity": r.entity_type, "entity_id": r.entity_id, "from": r.from_state,
                   "to": r.to_state, "summary": r.summary, "actor": who.get(r.actor_id, "Cleo"), "cause": r.correlation_id}
                  for r in rows],
    }


@router.get("/events/{event_id}/audit")
def audit_log(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, "lead", "organiser", "faculty")
    rows = db.scalars(select(AuditRecord).where(AuditRecord.event_id == e.id).order_by(AuditRecord.id.desc())).all()
    who = names(db, [r.actor_id for r in rows])
    return [{"id": r.id, "at": r.at, "action": r.action, "reason": r.reason, "actor": who.get(r.actor_id, "Cleo")} for r in rows]


# ---- live updates

def _latest(event_id: int) -> int:
    with SessionLocal() as db:
        return db.scalar(select(func.max(StateTransition.id)).where(StateTransition.event_id == event_id)) or 0


@router.get("/events/{event_id}/pulse")
def pulse(event_id: int, user: Me, db: DB):
    """A cheap "has anything changed?" for the phone app, which polls."""
    get_event(db, user, event_id, *INSIDE)
    return {"latest": _latest(event_id)}


@router.get("/events/{event_id}/stream")
def stream(event_id: int, user: Me, db: DB):
    """Server-sent events for the website: one message each time the event's history grows."""
    get_event(db, user, event_id, *INSIDE)
    db.close()  # don't hold a connection for as long as the page is open

    async def changes():
        last = None
        for _ in range(150):  # about 5 minutes, then the browser reconnects and is checked again
            latest = await run_in_threadpool(_latest, event_id)
            yield f"data: {json.dumps({'latest': latest})}\n\n" if latest != last else ": still here\n\n"
            last = latest
            await asyncio.sleep(2)

    return StreamingResponse(changes(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})


# ---- notifications

@router.get("/notifications")
def notifications(user: Me, db: DB):
    rows = db.scalars(select(Notification).where(Notification.user_id == user.id).order_by(Notification.id.desc()).limit(50)).all()
    return {
        "unread": db.scalar(select(func.count()).select_from(Notification).where(
            Notification.user_id == user.id, Notification.read_at.is_(None))),
        "items": [{"id": n.id, "title": n.title, "body": n.body, "link": n.link, "needs_ack": n.needs_ack,
                   "created_at": n.created_at, "read_at": n.read_at, "acked_at": n.acked_at} for n in rows],
    }


@router.post("/notifications/read")
def read_all(user: Me, db: DB):
    db.execute(update(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None)).values(read_at=now()))
    db.commit()
    return {"ok": True}


@router.post("/notifications/{notification_id}/ack")
def acknowledge(notification_id: int, user: Me, db: DB):
    n = get_or_404(db, Notification, notification_id, "message", user_id=user.id)
    n.acked_at = n.acked_at or now()
    n.read_at = n.read_at or now()
    if n.alert_id:
        confirm(db, n.alert_id, user.id)
    db.commit()
    return {"ok": True}


# ---- offline sync

class QueuedChange(BaseModel):
    op_id: str = Field(min_length=8, max_length=80)
    task_id: int
    to: Literal["in_progress", "blocked", "completed"]
    base_version: int  # the task version the person was looking at
    reason: str = Field("", max_length=300)
    made_at: datetime


class SyncBatch(BaseModel):
    changes: list[QueuedChange] = Field(max_length=50)


@router.post("/sync")
def sync(body: SyncBatch, user: Me, db: DB):
    """Changes made without signal. Each one is applied, recognised as a repeat, or parked for an organiser."""
    results = []
    for c in body.changes:
        seen = db.get(IdempotencyKey, (user.id, f"sync:{c.op_id}"))
        if seen:
            results.append({"op_id": c.op_id, "result": "already_synced"})
            continue
        t = db.get(Task, c.task_id)
        if t is None:
            results.append({"op_id": c.op_id, "result": "refused", "message": "That task is gone."})
            continue
        e = db.get(Event, t.event_id)
        planning.lock_event(db, e)
        db.refresh(t)
        db.add(IdempotencyKey(user_id=user.id, key=f"sync:{c.op_id}", response={}))
        db.flush()
        if t.status == c.to:
            result = {"result": "applied"}
        elif t.version != c.base_version:
            db.add(SyncConflict(event_id=e.id, task_id=t.id, user_id=user.id, wanted=c.to, found=t.status, made_at=c.made_at))
            tell(db, crew.organisers(db, e), f"{user.name} was offline and disagrees about “{t.title}”",
                 f"They say {c.to.replace('_', ' ')}; it's now {t.status.replace('_', ' ')}.",
                 link=f"/events/{e.id}", event_id=e.id, needs_ack=True)
            result = {"result": "conflict", "message": f"“{t.title}” changed while you were offline. An organiser will decide."}
        else:
            try:
                with db.begin_nested():
                    planning.change_status(db, e, t, c.to, actor_id=user.id, reason=c.reason,
                                           manager=event_role(db, user, e) in MANAGE)
                result = {"result": "applied"}
            except AppError as exc:
                result = {"result": "refused", "message": exc.message}
        db.commit()  # one at a time, so one bad change doesn't undo the others
        results.append({"op_id": c.op_id, "task_id": t.id, "version": t.version, **result})
    return results


@router.get("/events/{event_id}/conflicts")
def conflicts(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    rows = db.scalars(select(SyncConflict).where(SyncConflict.event_id == e.id, SyncConflict.status == "open")).all()
    who = names(db, [c.user_id for c in rows])
    return [{"id": c.id, "task": db.get(Task, c.task_id).title, "who": who[c.user_id], "wanted": c.wanted,
             "found": c.found, "made_at": c.made_at} for c in rows]


@router.post("/conflicts/{conflict_id}/settle")
def settle_conflict(conflict_id: int, body: Answer, user: Me, db: DB):
    c = db.get(SyncConflict, conflict_id, with_for_update=True)
    if c is None or c.status != "open":
        raise not_found("conflict")
    e = get_event(db, user, c.event_id, *MANAGE)
    if body.accept:
        planning.change_status(db, e, db.get(Task, c.task_id), c.wanted, actor_id=user.id, manager=True,
                               reason="Settled an offline conflict")
    c.status = "applied" if body.accept else "dismissed"
    audit(db, "offline_conflict", "task", c.task_id, f"{c.status}: {c.wanted}", actor_id=user.id, event_id=e.id)
    db.commit()
    return {"status": c.status}
