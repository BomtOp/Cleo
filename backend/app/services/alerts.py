"""Notices for everyone or a targeted slice at an event, with read receipts."""
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from ..core.db import now
from ..core.history import record
from ..models import AlertReceipt, Assignment, Event, EventAlert, Registration, Task
from .crew import organisers
from .notify import tell
from .push import send_push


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
        sliced = set(db.scalars(select(Assignment.user_id).join(Task).where(
            Task.event_id == event.id, Task.team == team_name,
            Assignment.status.in_(("offered", "accepted", "active", "completed")))))
        return sliced, set()
    return team, coming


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
    record(db, "alert", alert, f"Told {audience}: {title}", actor_id=actor_id, event_id=event.id, to_state=kind)
    team, coming = recipients(db, event, audience)
    all_targets = team | coming
    for uid in all_targets:
        db.add(AlertReceipt(alert_id=alert.id, user_id=uid, acked_at=now() if uid == actor_id else None))
    head = {"emergency": "Emergency: "}.get(kind, "") + title
    link = f"/events/{event.id}"
    needs_ack_team = kind != "news" or audience != "everyone"
    needs_ack_guest = kind == "emergency" or audience == "checked_in"
    tell(db, team, head, body, link=team_link or link, event_id=event.id, needs_ack=needs_ack_team)
    tell(db, coming, head, f"{body} {event.name}".strip(), link=link, event_id=event.id, needs_ack=needs_ack_guest)
    send_push(db, all_targets - ({actor_id} if actor_id else set()), head, body or event.name, link=team_link or link)
    return alert


def showing(db, event: Event, *, user_id: int | None = None, include_unacked: bool = False) -> list[dict]:
    order = {"emergency": 0, "delay": 1}
    rows = db.scalars(select(EventAlert).where(EventAlert.event_id == event.id, EventAlert.cleared_at.is_(None))
                      .order_by(EventAlert.id.desc()).limit(10)).all()
    alert_ids = [a.id for a in rows]
    receipts_by_alert: dict[int, list[AlertReceipt]] = {aid: [] for aid in alert_ids}
    if alert_ids:
        for r in db.scalars(select(AlertReceipt).options(selectinload(AlertReceipt.user)).where(AlertReceipt.alert_id.in_(alert_ids))):
            receipts_by_alert[r.alert_id].append(r)

    out = []
    for a in sorted(rows, key=lambda x: order.get(x.kind, 2)):
        recs = receipts_by_alert.get(a.id, [])
        acked = sum(1 for r in recs if r.acked_at is not None)
        mine = next((r for r in recs if r.user_id == user_id), None) if user_id else None
        item = {
            "id": a.id,
            "kind": a.kind,
            "audience": a.audience,
            "title": a.title,
            "body": a.body,
            "created_at": a.created_at,
            "total_recipients": len(recs),
            "acked_count": acked,
            "my_receipt": mine is not None,
            "my_acked": bool(mine and mine.acked_at is not None),
        }
        if include_unacked:
            item["unacked"] = [{"id": r.user_id, "name": r.user.name} for r in recs if r.acked_at is None][:20]
        out.append(item)
    return out
