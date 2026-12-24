"""Checking what people upload, and the short-lived links they download with."""
import base64
import binascii
import hashlib
import hmac
import json
import re
import time

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..core.errors import AppError, conflict, invalid, not_found
from ..models import Document, Event, User

BIGGEST = 5 * 1024 * 1024
PER_EVENT = 60 * 1024 * 1024  # the database is small, so one event can't fill it
SIGNS = ((b"%PDF-", "application/pdf", "pdf"), (b"\xff\xd8\xff", "image/jpeg", "jpg"), (b"\x89PNG\r\n\x1a\n", "image/png", "png"))


def clean_name(name: str) -> str:
    return re.sub(r"[^\w.\- ]+", "", name.replace("/", " ")).strip(" .")[:80] or "file"


def read_upload(data: str) -> tuple[bytes, str, str]:
    """What a file is comes from its first bytes, never from its name."""
    if len(data) > BIGGEST * 4 / 3 + 200:
        raise AppError(413, "too_big", "That file is too big. Try one under 5 MB.")
    try:
        raw = base64.b64decode(data.partition(",")[2] if data.startswith("data:") else data, validate=True)
    except (binascii.Error, ValueError):
        raise invalid("That file didn't arrive in one piece. Try again.") from None
    for start, mime, ext in SIGNS:
        if raw.startswith(start):
            return raw, mime, ext
    raise invalid("Use a PDF, a JPEG or a PNG.")


def keep(db: Session, event_id: int, owner_type: str, owner_id: int, kind: str, name: str, data: str, user_id: int) -> Document:
    raw, mime, ext = read_upload(data)
    db.execute(select(Event.id).where(Event.id == event_id).with_for_update())  # makes the limit exact
    used = db.scalar(select(func.coalesce(func.sum(Document.size), 0)).where(Document.event_id == event_id))
    if used + len(raw) > PER_EVENT:
        raise conflict("full", "This event has used up its space for files. Delete some first.")
    name = clean_name(name)
    if not name.lower().endswith((f".{ext}", ".jpeg" if ext == "jpg" else f".{ext}")):
        name = f"{name.rsplit('.', 1)[0]}.{ext}"
    d = Document(event_id=event_id, owner_type=owner_type, owner_id=owner_id, kind=kind, name=name, mime=mime, size=len(raw), data=raw, uploaded_by=user_id)
    db.add(d)
    db.flush()
    return d


def files_of(db: Session, owner_type: str, ids) -> dict[int, list[dict]]:
    out: dict[int, list[dict]] = {}
    for d in db.scalars(select(Document).where(Document.owner_type == owner_type, Document.owner_id.in_(list(ids))).order_by(Document.id)):
        out.setdefault(d.owner_id, []).append({"id": d.id, "kind": d.kind, "name": d.name, "size": d.size, "created_at": d.created_at})
    return out


def _sign(user: User, body: str) -> str:
    # The stored password hash is the secret, so nothing extra has to be configured and a new password ends old links.
    return hmac.new(user.password_hash.encode(), body.encode(), hashlib.sha256).hexdigest()[:40]


def make_token(user: User, kind: str, item: int, minutes: int = 10) -> str:
    body = base64.urlsafe_b64encode(json.dumps([user.id, kind, item, int(time.time()) + minutes * 60]).encode()).decode().rstrip("=")
    return f"{body}.{_sign(user, body)}"


def read_token(db: Session, token: str) -> tuple[User, str, int]:
    try:
        body, sign = token.split(".")
        user_id, kind, item, ends = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        user = db.get(User, int(user_id))
    except (ValueError, TypeError):
        raise not_found("file") from None
    if user is None or not hmac.compare_digest(sign, _sign(user, body)):
        raise not_found("file")
    if ends < time.time():
        raise AppError(410, "link_over", "This download link has run out. Go back to Cleo and press the button again.")
    return user, kind, item
