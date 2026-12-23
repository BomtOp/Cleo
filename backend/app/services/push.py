"""Best-effort Web Push delivery via VAPID. Never fails a transaction if keys are unset or a browser is gone."""
import json
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.config import settings
from ..models import PushSubscription

log = logging.getLogger("cleo.push")


def push_enabled() -> bool:
    return bool(settings.vapid_public_key and settings.vapid_private_key)


def send_push(db: Session, user_ids, title: str, body: str = "", *, link: str = "") -> int:
    """Deliver a Web Push payload to all stored subscriptions for the given users."""
    if not push_enabled():
        return 0
    ids = {u for u in user_ids if u}
    if not ids:
        return 0
    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        return 0

    subs = db.scalars(select(PushSubscription).where(PushSubscription.user_id.in_(ids))).all()
    if not subs:
        return 0

    payload = json.dumps({"title": title, "body": body, "url": f"{settings.web_origin}{link}" if link else settings.web_origin})
    sent = 0
    for sub in subs:
        try:
            webpush(
                subscription_info={"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
                data=payload,
                vapid_private_key=settings.vapid_private_key,
                vapid_claims={"sub": settings.vapid_subject},
                ttl=3600,
            )
            sent += 1
        except WebPushException as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status in (404, 410):
                db.delete(sub)
            else:
                log.warning("Web push failed for sub %s: %s", sub.id, exc)
        except Exception as exc:
            log.warning("Web push error for sub %s: %s", sub.id, exc)
    return sent
