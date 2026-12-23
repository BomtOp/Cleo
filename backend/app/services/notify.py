"""Writes notifications. Called inside the transaction that makes the change, so a rollback also
removes the message, and a commit can never lose it. The worker delivers email copies afterwards."""
from datetime import timedelta

from sqlalchemy.orm import Session

from ..core.db import now
from ..models import Notification


def tell(
    db: Session, user_ids, title: str, body: str = "", *, link: str = "", event_id: int | None = None,
    needs_ack: bool = False, escalate_to: int | None = None, escalate_after: int = 10,
    alert_id: int | None = None,
) -> None:
    for user_id in {u for u in user_ids if u}:
        db.add(Notification(
            user_id=user_id, title=title, body=body, link=link, event_id=event_id, needs_ack=needs_ack, alert_id=alert_id,
            escalate_to=escalate_to if escalate_to != user_id else None,
            escalate_at=now() + timedelta(minutes=escalate_after) if needs_ack and escalate_to else None,
        ))
