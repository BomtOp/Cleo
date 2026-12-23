"""Ask Cleo, and the organisers' list of questions it couldn't answer."""
from fastapi import APIRouter, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from ..core.config import settings
from ..core.db import now
from ..core.errors import AppError, not_found
from ..core.permissions import MANAGE, PUBLIC, event_role, get_event
from ..core.security import DB, Me
from ..models import Event, Question, QuestionAsker
from ..services import answers
from ..services.crew import organisers
from ..services.notify import tell
from ..services.planning import lock_event
from .clubs import get_or_404
from .identity import _throttle
from .photos import open_event

router = APIRouter(tags=["questions"])


class Asked(BaseModel):
    text: str = Field(min_length=2, max_length=300)


def _answer(db, e: Event, text: str, who: str) -> dict:
    _throttle(f"ask-cleo:{who}", 20, 300)
    try:
        _throttle("ask-claude", 200, 3600)  # a ceiling on what the paid model can cost, for the whole site
        claude = True
    except AppError:
        claude = False
    a = answers.answer(db, e, text.strip(), may_use_claude=claude)
    return {"answer": a.text if a else None, "source": a.source if a else None, "sure": bool(a and a.sure), "by": a.by if a else "cleo"}


@router.post("/events/{event_id}/ask")
def ask(event_id: int, body: Asked, user: Me, db: DB):
    return _answer(db, open_event(db, user, event_id), body.text, str(user.id))


@router.post("/public/events/{slug}/ask")
def ask_signed_out(slug: str, body: Asked, db: DB, request: Request):
    e = db.scalar(select(Event).where(Event.slug == slug, Event.status.in_(PUBLIC)))
    if e is None:
        raise not_found("event")
    return _answer(db, e, body.text, request.headers.get("x-forwarded-for", "") or request.client.host)


@router.get("/events/{event_id}/questions")
def questions(event_id: int, user: Me, db: DB):
    e = open_event(db, user, event_id)
    manage = event_role(db, user, e) in MANAGE
    waiting = dict(db.execute(select(QuestionAsker.question_id, func.count()).join(Question).where(Question.event_id == e.id).group_by(QuestionAsker.question_id)).all())
    mine = set(db.scalars(select(QuestionAsker.question_id).where(QuestionAsker.user_id == user.id)))
    rows = [{"id": q.id, "text": q.text, "answer": q.answer, "people": waiting.get(q.id, 0), "mine": q.id in mine, "created_at": q.created_at}
            for q in db.scalars(select(Question).where(Question.event_id == e.id).order_by(Question.id))]
    return {"can_manage": manage, "claude": bool(settings.anthropic_api_key), "answered": [q for q in rows if q["answer"]],
            "waiting": sorted((q for q in rows if not q["answer"] and (manage or q["mine"])), key=lambda q: (-q["people"], q["id"]))}


@router.post("/events/{event_id}/questions", status_code=201)
def send_to_organisers(event_id: int, body: Asked, user: Me, db: DB):
    """Cleo couldn't say. The same question from ten people lands as one line with ten people behind it."""
    e = open_event(db, user, event_id)
    _throttle(f"question:{user.id}", 8, 600)
    lock_event(db, e)
    text = " ".join(body.text.split())
    q = next((q for q in db.scalars(select(Question).where(Question.event_id == e.id, Question.answer == ""))
              if q.text.lower() == text.lower() or answers.alike(q.text, text) >= 0.8), None)
    if q is None:
        q = Question(event_id=e.id, text=text)
        db.add(q)
        db.flush()
        tell(db, organisers(db, e), f"Someone asks: {text}", f"About {e.name}. Your answer goes to everyone who asks after this.",
             link=f"/events/{e.id}/questions", event_id=e.id)
    db.execute(insert(QuestionAsker).values(question_id=q.id, user_id=user.id).on_conflict_do_nothing())
    db.commit()
    return {"id": q.id}


class Known(BaseModel):
    text: str = Field(min_length=3, max_length=300)
    answer: str = Field(min_length=1, max_length=600)


@router.post("/events/{event_id}/faq", status_code=201)
def add_known(event_id: int, body: Known, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    q = Question(event_id=e.id, text=body.text.strip(), answer=body.answer.strip(), answered_by=user.id, answered_at=now())
    db.add(q)
    db.commit()
    return {"id": q.id}


class Told(BaseModel):
    answer: str = Field(min_length=1, max_length=600)


@router.put("/events/{event_id}/questions/{question_id}")
def answer_question(event_id: int, question_id: int, body: Told, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    q = get_or_404(db, Question, question_id, "question", event_id=e.id)
    q.answer, q.answered_by, q.answered_at = body.answer.strip(), user.id, now()
    tell(db, db.scalars(select(QuestionAsker.user_id).where(QuestionAsker.question_id == q.id)).all(), f"Answered: {q.text}", q.answer,
         link=f"/events/{e.id}/ask", event_id=e.id)
    db.commit()
    return {"ok": True}


@router.delete("/events/{event_id}/questions/{question_id}")
def delete_question(event_id: int, question_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    db.delete(get_or_404(db, Question, question_id, "question", event_id=e.id))
    db.commit()
    return {"ok": True}
