"""Notices for everyone at an event: crew and ticket holders alike."""
from sqlalchemy import select

from ..core.db import now
from ..core.history import record
from ..models import Assignment, Event, EventAlert, Registration, Task
from .crew import organisers
from .notify import tell


def everyone(db, event: Event) -> tuple[set[int], set[int]]:
    """The people working on it, and the people coming."""
    team = organisers(db, event) | set(db.scalars(select(Assignment.user_id).join(Task).where(
        Task.event_id == event.id, Assignment.status.in_(("offered", "accepted", "active", "completed")))))
    coming = set(db.scalars(select(Registration.user_id).where(
        Registration.event_id == event.id, Registration.status == "confirmed")))
    return team, coming - team


def announce(db, event: Event, kind: str, title: str, body: str, *, actor_id: int | None, team_link: str = "") -> EventAlert:
    """Put a notice up and message everyone. A new delay replaces the last one, so nobody reads two different times."""
    if kind == "delay":
        for old in db.scalars(select(EventAlert).where(
                EventAlert.event_id == event.id, EventAlert.kind == "delay", EventAlert.cleared_at.is_(None))):
            old.cleared_at = now()
    alert = EventAlert(event_id=event.id, kind=kind, title=title, body=body, created_by=actor_id)
    db.add(alert)
    record(db, "alert", alert, f"Told everyone: {title}", actor_id=actor_id, event_id=event.id, to_state=kind)
    team, coming = everyone(db, event)
    head = {"emergency": "Emergency: "}.get(kind, "") + title
    link = f"/events/{event.id}"
    tell(db, team, head, body, link=team_link or link, event_id=event.id, needs_ack=kind != "news")
    tell(db, coming, head, f"{body} {event.name}".strip(), link=link, event_id=event.id, needs_ack=kind == "emergency")
    return alert


def showing(db, event: Event) -> list[dict]:
    order = {"emergency": 0, "delay": 1}
    rows = db.scalars(select(EventAlert).where(EventAlert.event_id == event.id, EventAlert.cleared_at.is_(None))
                      .order_by(EventAlert.id.desc()).limit(5)).all()
    return [{"id": a.id, "kind": a.kind, "title": a.title, "body": a.body, "created_at": a.created_at}
            for a in sorted(rows, key=lambda a: order.get(a.kind, 2))]
