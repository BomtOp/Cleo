"""Web Push: messages that reach a browser even when Cleo is closed.

Every notification is queued for push in the transaction that writes it, like the email copy. The worker sends it
afterwards, so a slow push service never holds a lock and a rolled-back change never buzzes anyone.
"""
import base64
import json
import logging
from datetime import timedelta
from urllib.parse import urlsplit

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from pywebpush import WebPushException, webpush
from requests import RequestException
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert

from ..core.config import settings
from ..core.db import now
from ..models import Notification, PushKey, PushSubscription

log = logging.getLogger("cleo.push")
STALE = timedelta(minutes=10)  # nobody wants yesterday's "doors open late"
# The browser hands us the address to post to, so only the real push services are accepted.
# Otherwise anyone could point the server at an address of their choosing.
SERVICES = ("fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com")


def known_service(endpoint: str) -> bool:
    try:
        url = urlsplit(endpoint)
        host, port = url.hostname or "", url.port
    except ValueError:
        return False
    return url.scheme == "https" and port in (None, 443) and not url.username and any(host == s or host.endswith("." + s) for s in SERVICES)


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def keys(db) -> tuple[str, str]:
    """(public, private). Two servers starting together agree, because only one row can exist."""
    if (row := db.get(PushKey, 1)) is None:
        new = ec.generate_private_key(ec.SECP256R1())
        db.execute(insert(PushKey).values(
            id=1, public=_b64(new.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)),
            private=_b64(new.private_numbers().private_value.to_bytes(32, "big")),
        ).on_conflict_do_nothing())
        db.commit()
        row = db.get(PushKey, 1)
    return row.public, row.private


def push_out(db) -> int:
    """Send what's queued. One try each: the message is in the inbox whatever happens here."""
    db.execute(update(Notification).where(Notification.push_status == "queued", Notification.created_at < now() - STALE).values(push_status="skipped"))
    rows = db.scalars(select(Notification).where(Notification.push_status == "queued")
                      .order_by(Notification.id).limit(40).with_for_update(skip_locked=True)).all()
    if not rows:
        return 0
    subs: dict[int, list[PushSubscription]] = {}
    for s in db.scalars(select(PushSubscription).where(PushSubscription.user_id.in_({n.user_id for n in rows}))):
        subs.setdefault(s.user_id, []).append(s)
    private = db.scalar(select(PushKey.private))
    for n in rows:
        sent = [_send(db, s, n, private) for s in subs.get(n.user_id, [])] if private and not n.read_at else []
        n.push_status = "sent" if any(sent) else "skipped"
    return len(rows)


def _send(db, sub: PushSubscription, n: Notification, private: str) -> bool:
    try:
        webpush(
            subscription_info={"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
            data=json.dumps({"title": n.title, "body": n.body, "link": n.link}), vapid_private_key=private,
            vapid_claims={"sub": settings.web_origin if settings.web_origin.startswith("https://") else "mailto:cleo@example.org"},
            ttl=600, timeout=5,
        )
        return True
    except WebPushException as no:
        gone = no.response is not None and no.response.status_code in (404, 410)
        if gone and sub in db:  # they turned it off, or the browser dropped it
            db.delete(sub)
            db.flush()
        log.info("Push %s not delivered: %s", n.id, "gone" if gone else no.message)
    except (RequestException, ValueError) as no:  # unreachable, or keys that aren't keys
        log.warning("Push %s failed: %s", n.id, type(no).__name__)
    return False
