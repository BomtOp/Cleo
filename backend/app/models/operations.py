"""Incidents, recovery, approvals, history and notifications."""
from datetime import datetime

from sqlalchemy import BigInteger, ForeignKey, Index, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..core.db import Base


class Incident(Base):
    __tablename__ = "incidents"
    __table_args__ = (
        Index(
            "uq_incidents_open_no_show", "assignment_id", unique=True,
            postgresql_where="kind = 'no_show' and status not in ('resolved','rejected','duplicate','withdrawn')",
        ),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str]  # no_show | equipment_down | venue_closed | speaker_delay | gate_overflow | other
    title: Mapped[str]
    description: Mapped[str] = mapped_column(default="")
    severity: Mapped[str] = mapped_column(default="medium")  # low | medium | high | critical
    status: Mapped[str] = mapped_column(default="reported")
    reporter_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))  # null = spotted by Cleo
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    task_id: Mapped[int | None] = mapped_column(ForeignKey("tasks.id", ondelete="SET NULL"))
    assignment_id: Mapped[int | None] = mapped_column(ForeignKey("assignments.id", ondelete="SET NULL"))
    resource_id: Mapped[int | None] = mapped_column(ForeignKey("resources.id"))
    run_item_id: Mapped[int | None] = mapped_column(ForeignKey("run_items.id", ondelete="SET NULL"))
    delay_minutes: Mapped[int | None]
    duplicate_of: Mapped[int | None] = mapped_column(ForeignKey("incidents.id"))
    is_simulation: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    resolved_at: Mapped[datetime | None]
    impacts: Mapped[list["IncidentImpact"]] = relationship(cascade="all, delete-orphan")
    plans: Mapped[list["RecoveryPlan"]] = relationship(cascade="all, delete-orphan", order_by="RecoveryPlan.rank")


class IncidentImpact(Base):
    __tablename__ = "incident_impacts"
    incident_id: Mapped[int] = mapped_column(ForeignKey("incidents.id", ondelete="CASCADE"), primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True)
    effect: Mapped[str]  # blocked | at_risk | safe
    path: Mapped[list[int]] = mapped_column(JSONB)  # task ids from the failure to this task
    reason: Mapped[str]


class RecoveryPlan(Base):
    """One way out of an incident. An incident usually has several, ranked."""

    __tablename__ = "recovery_plans"
    id: Mapped[int] = mapped_column(primary_key=True)
    incident_id: Mapped[int] = mapped_column(ForeignKey("incidents.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(default="awaiting_approval")
    rank: Mapped[int]
    title: Mapped[str]
    reasons: Mapped[list[str]] = mapped_column(JSONB)
    tradeoffs: Mapped[list[str]] = mapped_column(JSONB)
    # What was true when this was drawn up; compared again just before committing.
    snapshot: Mapped[dict] = mapped_column(JSONB)
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    decided_at: Mapped[datetime | None]
    decision_note: Mapped[str] = mapped_column(default="")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    actions: Mapped[list["RecoveryAction"]] = relationship(cascade="all, delete-orphan", order_by="RecoveryAction.id")
    incident: Mapped[Incident] = relationship(back_populates="plans")


class RecoveryAction(Base):
    __tablename__ = "recovery_actions"
    id: Mapped[int] = mapped_column(primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("recovery_plans.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str]
    params: Mapped[dict] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(default="pending")


class Approval(Base):
    """One step of an event's approval chain. Steps are decided in order."""

    __tablename__ = "approvals"
    __table_args__ = (UniqueConstraint("event_id", "round", "step"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"))
    round: Mapped[int] = mapped_column(default=1)  # a rejected proposal can be fixed and sent again
    step: Mapped[int]
    approver_role: Mapped[str]  # faculty | admin
    status: Mapped[str] = mapped_column(default="pending")
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    decided_at: Mapped[datetime | None]
    reason: Mapped[str] = mapped_column(default="")


class StateTransition(Base):
    """Append-only (enforced by a trigger). The event replay is built from this table alone."""

    __tablename__ = "state_transitions"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    event_id: Mapped[int | None] = mapped_column(index=True)
    club_id: Mapped[int | None] = mapped_column(index=True)
    entity_type: Mapped[str]
    entity_id: Mapped[int]
    from_state: Mapped[str | None]
    to_state: Mapped[str]
    actor_id: Mapped[int | None]
    summary: Mapped[str]
    correlation_id: Mapped[str | None]  # ties an incident to everything done because of it
    at: Mapped[datetime]


class AuditRecord(Base):
    """Append-only record of overrides, permission changes and other governance actions."""

    __tablename__ = "audit_records"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    event_id: Mapped[int | None] = mapped_column(index=True)
    club_id: Mapped[int | None]
    actor_id: Mapped[int | None]
    action: Mapped[str]
    entity_type: Mapped[str]
    entity_id: Mapped[int]
    reason: Mapped[str]
    at: Mapped[datetime]


class Notification(Base):
    """Also the outbox: written in the same transaction as the change it is about,
    then delivered by the worker. sent, read and acknowledged are three different facts."""

    __tablename__ = "notifications"
    __table_args__ = (Index("ix_notifications_due", "next_try_at", postgresql_where="email_status = 'queued'"),
                      Index("ix_notifications_push", "id", postgresql_where="push_status = 'queued'"))
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    event_id: Mapped[int | None] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"))
    title: Mapped[str]
    body: Mapped[str] = mapped_column(default="")
    link: Mapped[str] = mapped_column(default="")
    needs_ack: Mapped[bool] = mapped_column(default=False)
    alert_id: Mapped[int | None] = mapped_column(ForeignKey("event_alerts.id", ondelete="SET NULL"), index=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    read_at: Mapped[datetime | None]
    acked_at: Mapped[datetime | None]
    # If nobody acknowledges by then, tell someone else.
    escalate_at: Mapped[datetime | None]
    escalate_to: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    escalated_at: Mapped[datetime | None]
    email_status: Mapped[str] = mapped_column(default="queued")  # queued | sent | failed | skipped
    push_status: Mapped[str] = mapped_column(default="queued", server_default="skipped")  # queued | sent | skipped
    attempts: Mapped[int] = mapped_column(default=0)
    next_try_at: Mapped[datetime] = mapped_column(server_default=func.now())


class IdempotencyKey(Base):
    """Remembers the answer to a request, so a retry gets the same answer instead of a second effect."""

    __tablename__ = "idempotency_keys"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(primary_key=True)
    response: Mapped[dict | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class SyncConflict(Base):
    """An offline change that no longer fits. An organiser decides what wins."""

    __tablename__ = "sync_conflicts"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    wanted: Mapped[str]
    found: Mapped[str]
    made_at: Mapped[datetime]
    status: Mapped[str] = mapped_column(default="open")  # open | applied | dismissed
