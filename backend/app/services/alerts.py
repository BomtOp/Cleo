"""Notices for everyone or a targeted slice at an event, with read receipts."""
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import selectinload

from ..core.db import now
from ..core.history import record
from ..models import AlertReceipt, Assignment, Event, EventAlert, EventTeam, Notification, Registration, Task
from .crew import organisers
from .notify import tell


NAMES = {"checked_in": "guests who have checked in", "crew": "the crew", "organisers": "the organisers"}


def everyone(db, event: Event) -> tuple[set[int], set[int]]:
    """The people working on it, and the people coming."""
    team = organisers(db, event) | set(db.scalars(select(Assignment.user_id).join(Task).where(
        Task.event_id == event.id, Assignment.status.in_(("offered", "accepted", "active", "completed")))))
    coming = set(db.scalars(select(Registration.user_id).where(
        Registration.event_id == event.id, Registration.status == "confirmed")))
    return team, coming - team


def recipients(db, event: Event, audience: str = "everyone") -> tuple[set[int], set[int]]:
    """Resolve (crew_ids, guest_ids) for a target audience slice."""
    team, coming = everyone(db, event)
    if audience == "everyone":
        return team, coming
    if audience == "organisers":
        return organisers(db, event), set()
    if audience == "crew":
        return team, set()
    if audience == "checked_in":
        checked = set(db.scalars(select(Registration.user_id).where(
            Registration.event_id == event.id, Registration.status == "confirmed", Registration.checked_in_at.is_not(None))))
        return set(), checked
    if audience.startswith("team:"):
        team_name = audience.removeprefix("team:").strip()
        sliced = set(db.scalars(select(Assignment.user_id).join(Task).join(EventTeam, EventTeam.id == Task.team_id).where(
            Task.event_id == event.id, EventTeam.name == team_name,
            Assignment.status.in_(("offered", "accepted", "active", "completed")))))
        return sliced, set()
    raise ValueError(f"unknown audience: {audience}")  # never fall back to telling everyone


def announce(
    db, event: Event, kind: str, title: str, body: str, *,
    actor_id: int | None, team_link: str = "", audience: str = "everyone",
) -> EventAlert:
    """Put a notice up, record receipts, and message the target audience."""
    if kind == "delay" and audience == "everyone":
        for old in db.scalars(select(EventAlert).where(
                EventAlert.event_id == event.id, EventAlert.kind == "delay",
                EventAlert.audience == "everyone", EventAlert.cleared_at.is_(None))):
            old.cleared_at = now()
    alert = EventAlert(event_id=event.id, kind=kind, audience=audience, title=title, body=body, created_by=actor_id)
    db.add(alert)
    db.flush()
    # Everyone working on the event can read its history, so a message for some of them isn't quoted there.
    said = f"Told everyone: {title}" if audience == "everyone" else f"Sent a message to {NAMES.get(audience) or audience.removeprefix('team:') + ' team'}"
    record(db, "alert", alert, said, actor_id=actor_id, event_id=event.id, to_state=kind)
    team, coming = recipients(db, event, audience)
    ask_team = kind != "news" or audience != "everyone"
    ask_guests = kind == "emergency" or audience == "checked_in"
    # A receipt means "we asked this person to confirm", so the count is only of people who can.
    asked = (team if ask_team else set()) | (coming if ask_guests else set())
    db.add_all(AlertReceipt(alert_id=alert.id, user_id=uid, acked_at=now() if uid == actor_id else None) for uid in asked)
    head = {"emergency": "Emergency: "}.get(kind, "") + title
    link = f"/events/{event.id}"
    tell(db, team, head, body, link=team_link or link, event_id=event.id, needs_ack=ask_team, alert_id=alert.id)
    tell(db, coming, head, f"{body} {event.name}".strip(), link=link, event_id=event.id, needs_ack=ask_guests, alert_id=alert.id)
    if actor_id:
        confirm(db, alert.id, actor_id)  # whoever wrote it has seen it
    return alert


def confirm(db, alert_id: int, user_id: int) -> bool:
    """One "Got it" settles the receipt and every message about this alert, reminders included."""
    db.flush()
    db.execute(update(Notification).where(
        Notification.alert_id == alert_id, Notification.user_id == user_id, Notification.acked_at.is_(None),
    ).values(acked_at=now(), read_at=func.coalesce(Notification.read_at, now())))
    receipt = db.get(AlertReceipt, (alert_id, user_id))
    if receipt and receipt.acked_at is None:
        receipt.acked_at = now()
    return receipt is not None


def showing(db, event: Event, *, user_id: int | None = None, manage: bool = False) -> list[dict]:
    """What's up right now for this reader. A message for some people is only shown to them and to the organisers.
    With no user_id it is the public page, which gets the messages for everyone and nothing else."""
    order = {"emergency": 0, "delay": 1}
    q = select(EventAlert).where(EventAlert.event_id == event.id, EventAlert.cleared_at.is_(None))
    if not manage:
        mine = select(AlertReceipt.alert_id).where(AlertReceipt.user_id == user_id)
        q = q.where(or_(EventAlert.audience == "everyone", EventAlert.id.in_(mine)) if user_id else EventAlert.audience == "everyone")
    rows = sorted(db.scalars(q.order_by(EventAlert.id.desc()).limit(10)), key=lambda a: order.get(a.kind, 2))
    out = [{"id": a.id, "kind": a.kind, "title": a.title, "body": a.body, "created_at": a.created_at} for a in rows]
    if not user_id or not rows:
        return out
    receipts = db.scalars(select(AlertReceipt).options(selectinload(AlertReceipt.user)).where(
        AlertReceipt.alert_id.in_([a.id for a in rows]), *([] if manage else [AlertReceipt.user_id == user_id]))).all()
    for a, item in zip(rows, out):
        asked = [r for r in receipts if r.alert_id == a.id]
        mine = next((r for r in asked if r.user_id == user_id), None)
        item |= {"my_receipt": mine is not None, "my_acked": bool(mine and mine.acked_at)}
        if manage:  # who has and hasn't answered is for the organisers
            waiting = [{"id": r.user_id, "name": r.user.name} for r in asked if r.acked_at is None]
            item |= {"audience": a.audience, "total_recipients": len(asked), "acked_count": len(asked) - len(waiting), "unacked": waiting}
    return out
