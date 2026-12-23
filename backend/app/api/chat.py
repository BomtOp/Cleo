"""One chat per event for the people working on it, with a one-tap check that everything is on plan."""
from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import selectinload

from ..core.errors import conflict, forbidden, invalid
from ..core.idempotency import Key, once
from ..core.permissions import INSIDE, MANAGE, event_role, get_event
from ..core.security import DB, Me
from ..models import ChatAnswer, ChatMessage, User
from ..services.alerts import everyone
from ..services.crew import organisers
from ..services.notify import tell
from .clubs import get_or_404
from .identity import _throttle

router = APIRouter(prefix="/events/{event_id}/chat", tags=["chat"])


@router.get("")
def read_chat(event_id: int, user: Me, db: DB, before: int | None = None):
    e = get_event(db, user, event_id, *INSIDE)
    q = select(ChatMessage).where(ChatMessage.event_id == e.id).options(
        selectinload(ChatMessage.user), selectinload(ChatMessage.answers).selectinload(ChatAnswer.user))
    if before:
        q = q.where(ChatMessage.id < before)
    rows = db.scalars(q.order_by(ChatMessage.id.desc()).limit(60)).all()
    lead = organisers(db, e)
    return [{
        "id": m.id, "text": m.text, "is_check": m.is_check, "created_at": m.created_at, "mine": m.user_id == user.id,
        "user": {"id": m.user_id, "name": m.user.name, "organiser": m.user_id in lead},
        "answers": [{"id": a.user_id, "name": a.user.name, "ok": a.ok} for a in m.answers],
    } for m in reversed(rows)]


class NewMessage(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    is_check: bool = False


@router.post("", status_code=201)
def send(event_id: int, body: NewMessage, user: Me, db: DB, key: Key = None):
    e = get_event(db, user, event_id, *INSIDE)
    if not body.text.strip():
        raise invalid("Write something first.")
    if body.is_check and event_role(db, user, e) not in MANAGE:
        raise forbidden("Only organisers can ask everyone to check in.")
    _throttle(f"chat:{user.id}", 30, 60)

    def work():
        m = ChatMessage(event_id=e.id, user_id=user.id, text=body.text.strip(), is_check=body.is_check)
        db.add(m)
        db.flush()
        if body.is_check:
            team, _ = everyone(db, e)
            tell(db, team - {user.id}, m.text, "Tap to answer in the crew chat.", link=f"/events/{e.id}/chat", event_id=e.id)
        return {"id": m.id}

    return once(db, user, key, work)


class Answer(BaseModel):
    ok: bool


def _message(db, user: User, event_id: int, message_id: int) -> tuple:
    e = get_event(db, user, event_id, *INSIDE)
    return e, get_or_404(db, ChatMessage, message_id, "message", event_id=e.id)


@router.post("/{message_id}/answer")
def answer(event_id: int, message_id: int, body: Answer, user: Me, db: DB):
    e, m = _message(db, user, event_id, message_id)
    if not m.is_check:
        raise conflict("not_a_check", "There's nothing to answer here.")
    before = db.scalar(select(ChatAnswer.ok).where(ChatAnswer.message_id == m.id, ChatAnswer.user_id == user.id))
    db.execute(insert(ChatAnswer).values(message_id=m.id, user_id=user.id, ok=body.ok).on_conflict_do_update(
        index_elements=["message_id", "user_id"], set_={"ok": body.ok}))
    if not body.ok and before is not False:
        tell(db, organisers(db, e) - {user.id}, f"{user.name} needs a hand", f"They answered “{m.text}”",
             link=f"/events/{e.id}/chat", event_id=e.id, needs_ack=True)
    db.commit()
    return {"ok": True}


@router.delete("/{message_id}")
def take_back(event_id: int, message_id: int, user: Me, db: DB):
    e, m = _message(db, user, event_id, message_id)
    if m.user_id != user.id and event_role(db, user, e) not in MANAGE:
        raise forbidden("Only the person who wrote it, or an organiser, can remove it.")
    db.delete(m)
    db.commit()
    return {"ok": True}
