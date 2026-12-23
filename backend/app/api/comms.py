"""Communication enhancements: Web Push, Live Speaker Q&A & Polls, Shift Handover Notes, and Calendar/WhatsApp exports."""
import json
from datetime import timezone
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from ..core.config import settings
from ..core.db import now
from ..core.errors import conflict, forbidden, invalid, not_found
from ..core.permissions import MANAGE, PUBLIC, event_role, get_event
from ..core.security import DB, Me
from ..models import (
    Assignment,
    Event,
    LivePoll,
    LivePollVote,
    LiveQuestion,
    LiveQuestionVote,
    PushSubscription,
    RunItem,
    ShiftNote,
    Speaker,
    Task,
)
from ..services.push import keys, known_service
from .clubs import get_or_404
from .identity import _throttle
from .photos import open_event

router = APIRouter(tags=["comms"])


# ---- Web Push (VAPID)

class PushSubIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2000)
    p256dh: str = Field(min_length=10, max_length=500)
    auth: str = Field(min_length=10, max_length=500)


class PushUnsubIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2000)


@router.get("/push/public-key")
def push_public_key(user: Me, db: DB):
    return {"public_key": keys(db)[0]}


@router.get("/push/status")
def push_status(user: Me, db: DB):
    count = db.scalar(select(func.count()).select_from(PushSubscription).where(PushSubscription.user_id == user.id))
    return {"subscribed": count > 0, "count": count}


@router.post("/push/subscribe", status_code=201)
def push_subscribe(body: PushSubIn, user: Me, db: DB):
    if not known_service(body.endpoint):
        raise invalid("This browser's push service isn't one Cleo knows.")
    existing = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == body.endpoint))
    if existing:
        existing.user_id = user.id
        existing.p256dh = body.p256dh
        existing.auth = body.auth
    else:
        db.add(PushSubscription(user_id=user.id, endpoint=body.endpoint, p256dh=body.p256dh, auth=body.auth))
    db.commit()
    return {"ok": True}


@router.post("/push/unsubscribe")
def push_unsubscribe(body: PushUnsubIn, user: Me, db: DB):
    sub = db.scalar(select(PushSubscription).where(
        PushSubscription.endpoint == body.endpoint, PushSubscription.user_id == user.id))
    if sub:
        db.delete(sub)
        db.commit()
    return {"ok": True}


# ---- Live Speaker Q&A & Audience Polls

class NewLiveQuestion(BaseModel):
    speaker_id: int | None = None
    text: str = Field(min_length=5, max_length=280)


class QuestionStatus(BaseModel):
    status: Literal["open", "live", "answered"]


class NewLivePoll(BaseModel):
    question: str = Field(min_length=4, max_length=160)
    options: list[str] = Field(min_length=2, max_length=6)


class PollVoteIn(BaseModel):
    option_index: int = Field(ge=0, le=5)


@router.get("/events/{event_id}/qa")
def qa_board(event_id: int, user: Me, db: DB):
    e = open_event(db, user, event_id)
    can_manage = event_role(db, user, e) in MANAGE
    speakers = db.scalars(select(Speaker).where(Speaker.event_id == e.id).order_by(Speaker.id)).all()
    speaker_map = {s.id: s.name for s in speakers}

    q_rows = db.scalars(
        select(LiveQuestion)
        .options(selectinload(LiveQuestion.user), selectinload(LiveQuestion.votes))
        .where(LiveQuestion.event_id == e.id)
        .order_by(LiveQuestion.id.desc())
    ).all()
    order = {"live": 0, "open": 1, "answered": 2}
    questions = sorted(
        [{
            "id": q.id,
            "speaker_id": q.speaker_id,
            "speaker_name": speaker_map.get(q.speaker_id) if q.speaker_id else None,
            "text": q.text,
            "status": q.status,
            "by": q.user.name,
            "mine": q.user_id == user.id,
            "votes": len(q.votes),
            "my_vote": any(v.user_id == user.id for v in q.votes),
            "created_at": q.created_at,
        } for q in q_rows],
        key=lambda x: (order.get(x["status"], 3), -x["votes"], -x["id"]),
    )

    p_rows = db.scalars(
        select(LivePoll)
        .options(selectinload(LivePoll.votes))
        .where(LivePoll.event_id == e.id)
        .order_by(LivePoll.closed_at.is_not(None), LivePoll.id.desc())
    ).all()
    polls = []
    for p in p_rows:
        opts = json.loads(p.options_json)
        counts = [0] * len(opts)
        mine = None
        for v in p.votes:
            if 0 <= v.option_index < len(counts):
                counts[v.option_index] += 1
            if v.user_id == user.id:
                mine = v.option_index
        polls.append({
            "id": p.id,
            "question": p.question,
            "options": opts,
            "counts": counts,
            "total_votes": sum(counts),
            "my_vote": mine,
            "closed": p.closed_at is not None,
            "created_at": p.created_at,
        })

    return {
        "can_manage": can_manage,
        "speakers": [{"id": s.id, "name": s.name} for s in speakers],
        "questions": questions,
        "polls": polls,
    }


def _still_on(e: Event) -> None:
    if e.status not in ("approved", "live"):
        raise conflict("not_on", "This event is over, so questions and polls are closed.")


@router.post("/events/{event_id}/qa/questions", status_code=201)
def ask_live_question(event_id: int, body: NewLiveQuestion, user: Me, db: DB):
    e = open_event(db, user, event_id)
    _still_on(e)
    _throttle(f"live-question:{user.id}", 6, 600)
    if body.speaker_id is not None:
        get_or_404(db, Speaker, body.speaker_id, "speaker", event_id=e.id)
    q = LiveQuestion(event_id=e.id, speaker_id=body.speaker_id, user_id=user.id, text=body.text.strip())
    db.add(q)
    db.flush()
    # Author automatically upvotes their own question.
    db.add(LiveQuestionVote(question_id=q.id, user_id=user.id))
    db.commit()
    return {"id": q.id}


@router.post("/events/{event_id}/qa/questions/{question_id}/vote")
def toggle_question_vote(event_id: int, question_id: int, user: Me, db: DB):
    e = open_event(db, user, event_id)
    get_or_404(db, LiveQuestion, question_id, "question", event_id=e.id)
    vote = db.get(LiveQuestionVote, (question_id, user.id))
    if vote:
        db.delete(vote)
        voted = False
    else:
        db.add(LiveQuestionVote(question_id=question_id, user_id=user.id))
        voted = True
    db.commit()
    return {"voted": voted}


@router.post("/events/{event_id}/qa/questions/{question_id}/status")
def set_question_status(event_id: int, question_id: int, body: QuestionStatus, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    q = get_or_404(db, LiveQuestion, question_id, "question", event_id=e.id)
    q.status = body.status
    db.commit()
    return {"ok": True, "status": q.status}


@router.delete("/events/{event_id}/qa/questions/{question_id}")
def remove_question(event_id: int, question_id: int, user: Me, db: DB):
    """People can take back their own. Organisers can remove anything that shouldn't be on the screen."""
    e = open_event(db, user, event_id)
    q = get_or_404(db, LiveQuestion, question_id, "question", event_id=e.id)
    if q.user_id != user.id and event_role(db, user, e) not in MANAGE:
        raise forbidden("Only the organisers can remove someone else's question.")
    db.delete(q)
    db.commit()
    return {"ok": True}


@router.post("/events/{event_id}/qa/polls", status_code=201)
def create_poll(event_id: int, body: NewLivePoll, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    _still_on(e)
    cleaned = list(dict.fromkeys(o.strip()[:60] for o in body.options if o.strip()))
    if len(cleaned) < 2:
        raise invalid("Add at least two different choices.")
    p = LivePoll(event_id=e.id, created_by=user.id, question=body.question.strip(), options_json=json.dumps(cleaned))
    db.add(p)
    db.commit()
    return {"id": p.id}


@router.post("/events/{event_id}/qa/polls/{poll_id}/vote")
def vote_poll(event_id: int, poll_id: int, body: PollVoteIn, user: Me, db: DB):
    e = open_event(db, user, event_id)
    p = get_or_404(db, LivePoll, poll_id, "poll", event_id=e.id)
    if p.closed_at is not None:
        raise conflict("poll_closed", "This poll is already closed.")
    opts = json.loads(p.options_json)
    if body.option_index >= len(opts):
        raise invalid("That choice doesn't exist.")
    existing = db.get(LivePollVote, (poll_id, user.id))
    if existing:
        existing.option_index = body.option_index
    else:
        db.add(LivePollVote(poll_id=poll_id, user_id=user.id, option_index=body.option_index))
    db.commit()
    return {"ok": True}


@router.post("/events/{event_id}/qa/polls/{poll_id}/close")
def close_poll(event_id: int, poll_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    p = get_or_404(db, LivePoll, poll_id, "poll", event_id=e.id)
    if p.closed_at is None:
        p.closed_at = now()
        db.commit()
    return {"ok": True}


# ---- Shift Handover Notes per Post/Tent

def _can_use_task_notes(db, user, event: Event, task_id: int) -> bool:
    if event_role(db, user, event) in MANAGE:
        return True
    return db.scalar(select(Assignment.id).where(
        Assignment.task_id == task_id,
        Assignment.user_id == user.id,
        Assignment.status.in_(("offered", "accepted", "active", "completed")),
    )) is not None


class NewShiftNote(BaseModel):
    text: str = Field(min_length=2, max_length=300)
    urgent: bool = False


@router.get("/events/{event_id}/tasks/{task_id}/notes")
def list_shift_notes(event_id: int, task_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id)
    get_or_404(db, Task, task_id, "task", event_id=e.id)
    if not _can_use_task_notes(db, user, e, task_id):
        raise forbidden("Only crew assigned to this post or organisers can read handover notes.")
    rows = db.scalars(
        select(ShiftNote)
        .options(selectinload(ShiftNote.user))
        .where(ShiftNote.event_id == e.id, ShiftNote.task_id == task_id)
        .order_by(ShiftNote.resolved_at.is_not(None), ShiftNote.urgent.desc(), ShiftNote.id.desc())
    ).all()
    return [{
        "id": n.id,
        "text": n.text,
        "urgent": n.urgent,
        "by": n.user.name,
        "resolved": n.resolved_at is not None,
        "created_at": n.created_at,
    } for n in rows]


@router.post("/events/{event_id}/tasks/{task_id}/notes", status_code=201)
def add_shift_note(event_id: int, task_id: int, body: NewShiftNote, user: Me, db: DB):
    e = get_event(db, user, event_id)
    get_or_404(db, Task, task_id, "task", event_id=e.id)
    if not _can_use_task_notes(db, user, e, task_id):
        raise forbidden("Only crew assigned to this post or organisers can leave handover notes.")
    note = ShiftNote(event_id=e.id, task_id=task_id, user_id=user.id, text=body.text.strip(), urgent=body.urgent)
    db.add(note)
    db.commit()
    return {"id": note.id}


@router.post("/events/{event_id}/tasks/{task_id}/notes/{note_id}/resolve")
def resolve_shift_note(event_id: int, task_id: int, note_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id)
    get_or_404(db, Task, task_id, "task", event_id=e.id)
    if not _can_use_task_notes(db, user, e, task_id):
        raise forbidden("Only crew assigned to this post or organisers can update handover notes.")
    note = get_or_404(db, ShiftNote, note_id, "note", event_id=e.id, task_id=task_id)
    if note.resolved_at is None:
        note.resolved_at = now()
        db.commit()
    return {"ok": True}


# ---- Calendar (.ics) & Formatted WhatsApp Summary

def _ics_escape(value: str) -> str:
    return value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _ics_dt(dt) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


@router.get("/public/events/{slug}/calendar.ics")
def event_calendar(slug: str, db: DB):
    e = db.scalar(select(Event).where(Event.slug == slug, Event.status.in_(PUBLIC)))
    if not e:
        raise not_found("event")
    url = f"{settings.web_origin}/e/{e.slug}"
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Cleo//Campus Events//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        f"UID:cleo-event-{e.id}@cleo",
        f"DTSTAMP:{_ics_dt(now())}",
        f"DTSTART:{_ics_dt(e.starts_at)}",
        f"DTEND:{_ics_dt(e.ends_at)}",
        f"SUMMARY:{_ics_escape(e.name)}",
        f"DESCRIPTION:{_ics_escape((e.summary or e.name) + ' ' + url)}",
        f"URL:{url}",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    return Response(
        content="\r\n".join(lines) + "\r\n",
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{e.slug}.ics"'},
    )


@router.get("/public/events/{slug}/whatsapp")
def event_whatsapp_summary(slug: str, db: DB):
    e = db.scalar(select(Event).where(Event.slug == slug, Event.status.in_(PUBLIC)))
    if not e:
        raise not_found("event")
    tz = ZoneInfo(settings.campus_tz)
    start_local = e.starts_at.astimezone(tz)
    end_local = e.ends_at.astimezone(tz)
    when_str = f"{start_local.strftime('%a, %d %b · %I:%M %p')} – {end_local.strftime('%I:%M %p')}"
    price_str = f"₹{e.price}" if e.price else "Free entry"
    items = db.scalars(select(RunItem).where(RunItem.event_id == e.id).order_by(RunItem.starts_at).limit(4)).all()
    lines = [
        f"*{e.name}*",
        f"📅 {when_str}",
        f"🎟️ {price_str}",
    ]
    if e.summary:
        lines.append("")
        lines.append(e.summary.strip()[:240])
    if items:
        lines.append("")
        lines.append("*Lineup:*")
        for it in items:
            t = it.starts_at.astimezone(tz).strftime("%I:%M %p")
            lines.append(f"• {t}: {it.title}")
    lines.append("")
    lines.append(f"👉 Register & live updates: {settings.web_origin}/e/{e.slug}")
    return {"text": "\n".join(lines)}
