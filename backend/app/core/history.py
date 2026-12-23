"""The one way state changes. `move` checks the change is legal and records it for the replay."""
from sqlalchemy.orm import Session

from ..models import AuditRecord, StateTransition
from .db import now
from .errors import conflict

EVENT = {
    "draft": {"proposed", "cancelled"},
    "proposed": {"approved", "draft", "cancelled"},
    "approved": {"live", "draft", "cancelled"},
    "live": {"wrap_up", "cancelled"},
    "wrap_up": {"closed", "live"},
}
TASK = {
    "draft": {"ready", "cancelled"},
    "ready": {"assigned", "accepted", "in_progress", "blocked", "completed", "waived", "cancelled"},
    "assigned": {"ready", "accepted", "in_progress", "blocked", "completed", "waived", "cancelled"},
    "accepted": {"ready", "assigned", "in_progress", "blocked", "completed", "waived", "cancelled"},
    "in_progress": {"blocked", "completed", "ready", "waived", "cancelled"},
    "blocked": {"ready", "assigned", "accepted", "in_progress", "waived", "cancelled"},
    "completed": {"reopened"},
    "waived": {"reopened"},
    "cancelled": {"reopened"},
    "reopened": {"ready", "assigned", "accepted", "in_progress", "blocked", "completed", "waived", "cancelled"},
}
ASSIGNMENT = {
    "proposed": {"offered", "cancelled"},
    "offered": {"accepted", "declined", "expired", "cancelled"},
    "accepted": {"active", "declined", "cancelled", "no_show"},
    "active": {"completed", "cancelled", "no_show"},
}
INCIDENT = {
    "reported": {"triaged", "recovery_proposed", "resolved", "rejected", "duplicate", "withdrawn", "escalated"},
    "triaged": {"recovery_proposed", "resolved", "rejected", "duplicate", "withdrawn", "escalated"},
    "recovery_proposed": {"recovering", "triaged", "resolved", "rejected", "duplicate", "withdrawn", "escalated"},
    "escalated": {"recovery_proposed", "recovering", "resolved", "rejected"},
    "recovering": {"recovery_proposed", "resolved", "triaged", "escalated"},
}
PLAN = {
    "awaiting_approval": {"approved", "rejected", "stale", "cancelled"},
    "approved": {"completed", "failed"},
}
BOOKING = {
    "requested": {"confirmed", "rejected", "cancelled"},
    "confirmed": {"cancelled"},
}
RULES = {
    "event": EVENT, "task": TASK, "assignment": ASSIGNMENT,
    "incident": INCIDENT, "recovery_plan": PLAN, "booking": BOOKING,
}
TASK_DONE = ("completed", "waived", "cancelled")
ASSIGNMENT_HOLDS = ("offered", "accepted", "active")
ASSIGNMENT_ON = ("accepted", "active")
INCIDENT_CLOSED = ("resolved", "rejected", "duplicate", "withdrawn")


def record(
    db: Session, entity_type: str, entity, summary: str, *, actor_id: int | None, event_id: int | None = None,
    club_id: int | None = None, from_state: str | None = None, to_state: str | None = None, cause: str | None = None,
) -> None:
    if entity.id is None:
        db.flush()
    db.add(StateTransition(
        event_id=event_id, club_id=club_id, entity_type=entity_type, entity_id=entity.id, from_state=from_state,
        to_state=to_state or entity.status, actor_id=actor_id, summary=summary, correlation_id=cause, at=now(),
    ))


def move(
    db: Session, entity_type: str, entity, to_state: str, summary: str, *,
    actor_id: int | None, event_id: int | None = None, club_id: int | None = None, cause: str | None = None,
) -> None:
    current = entity.status
    if to_state not in RULES[entity_type].get(current, set()):
        raise conflict(
            "illegal_change", f"This {entity_type.replace('_', ' ')} is {current.replace('_', ' ')}, "
            f"so it can't become {to_state.replace('_', ' ')}.", current=current, wanted=to_state,
        )
    entity.status = to_state
    if hasattr(entity, "version"):
        entity.version += 1
    record(db, entity_type, entity, summary, actor_id=actor_id, event_id=event_id, club_id=club_id,
           from_state=current, to_state=to_state, cause=cause)


def audit(
    db: Session, action: str, entity_type: str, entity_id: int, reason: str, *,
    actor_id: int | None, event_id: int | None = None, club_id: int | None = None,
) -> None:
    db.add(AuditRecord(
        event_id=event_id, club_id=club_id, actor_id=actor_id, action=action,
        entity_type=entity_type, entity_id=entity_id, reason=reason, at=now(),
    ))
