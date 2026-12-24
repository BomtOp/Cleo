"""Team Radio: walkie-talkie push-to-talk voice clips, quick radio codes, and instant WebRTC team voice calls."""
import base64
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload

from ..core.db import now
from ..core.errors import forbidden, invalid
from ..core.permissions import MANAGE, event_role, get_event
from ..core.security import DB, Me
from ..models import Event, EventTeam, RadioPresence, RadioSignal, RadioTransmission
from .clubs import get_or_404

router = APIRouter(prefix="/events/{event_id}/radio", tags=["radio"])

CREW_ROLES = ("lead", "organiser", "faculty", "crew")
MAX_AUDIO_BYTES = 750 * 1024  # 750 KB (~30s opus/webm voice clip)
PRESENCE_TTL = timedelta(seconds=90)
SIGNAL_TTL = timedelta(minutes=2)


def _crew_event(db, user, event_id: int) -> tuple[Event, str]:
    e = get_event(db, user, event_id)
    role = event_role(db, user, e)
    if role not in CREW_ROLES:
        raise forbidden("Radio is for event crew and organisers only.")
    return e, role


def _channels(db, event: Event, role: str) -> list[dict]:
    teams = db.scalars(
        select(EventTeam.name).where(EventTeam.event_id == event.id).order_by(EventTeam.name)
    ).all()
    ch = [{"id": "all", "label": "CH 1 · All crew"}]
    idx = 2
    if role in MANAGE:
        ch.append({"id": "organisers", "label": f"CH {idx} · Organisers"})
        idx += 1
    for t in teams:
        ch.append({"id": f"team:{t}", "label": f"CH {idx} · {t}"})
        idx += 1
    return ch


def _check_channel(channel: str, role: str) -> str:
    c = (channel or "all").strip()
    if c == "organisers" and role not in MANAGE:
        raise forbidden("Only organisers can tune into the Organisers channel.")
    return c


@router.get("")
def radio_state(event_id: int, user: Me, db: DB, channel: str = "all"):
    e, role = _crew_event(db, user, event_id)
    ch = _check_channel(channel, role)

    # Touch caller's presence on this channel without overwriting their call state.
    pres = db.get(RadioPresence, (e.id, user.id))
    ts = now()
    if pres is None:
        pres = RadioPresence(event_id=e.id, user_id=user.id, channel=ch, in_call=False, muted=False, seen_at=ts)
        db.add(pres)
    else:
        if pres.channel != ch:
            pres.channel = ch
            pres.in_call = False
        pres.seen_at = ts
    db.commit()

    cutoff = ts - PRESENCE_TTL
    online_rows = db.scalars(
        select(RadioPresence)
        .options(selectinload(RadioPresence.user))
        .where(RadioPresence.event_id == e.id, RadioPresence.channel == ch, RadioPresence.seen_at >= cutoff)
        .order_by(RadioPresence.in_call.desc(), RadioPresence.user_id)
    ).all()

    tx_rows = db.scalars(
        select(RadioTransmission)
        .options(selectinload(RadioTransmission.user))
        .where(RadioTransmission.event_id == e.id, RadioTransmission.channel == ch)
        .order_by(RadioTransmission.id.desc())
        .limit(30)
    ).all()

    return {
        "channel": ch,
        "channels": _channels(db, e, role),
        "can_priority": role in MANAGE,
        "me": {"id": user.id, "name": user.name},
        "online": [{
            "id": p.user_id,
            "name": p.user.name,
            "in_call": p.in_call,
            "muted": p.muted,
            "me": p.user_id == user.id,
        } for p in online_rows],
        "in_call_count": sum(1 for p in online_rows if p.in_call),
        "transmissions": [{
            "id": t.id,
            "kind": t.kind,
            "text": t.text,
            "priority": t.priority,
            "duration_ms": t.duration_ms,
            "has_audio": bool(t.mime_type),
            "by": t.user.name,
            "user_id": t.user_id,
            "mine": t.user_id == user.id,
            "created_at": t.created_at,
        } for t in tx_rows],
    }


class TransmitIn(BaseModel):
    channel: str = Field("all", max_length=60)
    kind: Literal["voice", "code", "text"] = "voice"
    text: str = Field("", max_length=240)
    priority: bool = False
    mime_type: str = Field("", max_length=80)
    duration_ms: int = Field(0, ge=0, le=60000)
    audio_b64: str = ""


@router.post("/transmit", status_code=201)
def transmit(event_id: int, body: TransmitIn, user: Me, db: DB):
    e, role = _crew_event(db, user, event_id)
    ch = _check_channel(body.channel, role)
    priority = bool(body.priority and role in MANAGE)

    raw_audio: bytes | None = None
    mime = ""
    if body.kind == "voice":
        if not body.audio_b64:
            raise invalid("no_audio", "Hold the talk button to record a voice clip.")
        try:
            raw_audio = base64.b64decode(body.audio_b64, validate=True)
        except Exception:
            raise invalid("bad_audio", "Could not read that audio clip.")
        if len(raw_audio) == 0 or len(raw_audio) > MAX_AUDIO_BYTES:
            raise invalid("audio_size", "Voice clips must be under 30 seconds.")
        mime = (body.mime_type or "audio/webm").split(";")[0].strip()
    elif not body.text.strip():
        raise invalid("empty", "Say something or pick a quick radio code.")

    tx = RadioTransmission(
        event_id=e.id,
        channel=ch,
        user_id=user.id,
        kind=body.kind,
        text=body.text.strip(),
        priority=priority,
        mime_type=mime,
        duration_ms=body.duration_ms,
        audio=raw_audio,
    )
    db.add(tx)
    db.commit()
    return {"id": tx.id}


@router.get("/audio/{tx_id}")
def get_audio(event_id: int, tx_id: int, user: Me, db: DB):
    e, role = _crew_event(db, user, event_id)
    tx = get_or_404(db, RadioTransmission, tx_id, "transmission", event_id=e.id)
    _check_channel(tx.channel, role)
    if not tx.audio:
        raise invalid("no_audio", "This transmission has no audio.")
    return Response(content=tx.audio, media_type=tx.mime_type or "audio/webm")


class PresenceIn(BaseModel):
    channel: str = Field("all", max_length=60)
    in_call: bool = False
    muted: bool = False


@router.post("/presence")
def update_presence(event_id: int, body: PresenceIn, user: Me, db: DB):
    e, role = _crew_event(db, user, event_id)
    ch = _check_channel(body.channel, role)
    pres = db.get(RadioPresence, (e.id, user.id))
    ts = now()
    if pres is None:
        db.add(RadioPresence(event_id=e.id, user_id=user.id, channel=ch, in_call=body.in_call, muted=body.muted, seen_at=ts))
    else:
        pres.channel = ch
        pres.in_call = body.in_call
        pres.muted = body.muted
        pres.seen_at = ts
    db.commit()
    return {"ok": True}


class SignalIn(BaseModel):
    channel: str = Field("all", max_length=60)
    to_user_id: int
    kind: Literal["offer", "answer", "ice"]
    payload: str = Field(min_length=2, max_length=32000)


@router.post("/signal", status_code=201)
def send_signal(event_id: int, body: SignalIn, user: Me, db: DB):
    e, role = _crew_event(db, user, event_id)
    ch = _check_channel(body.channel, role)
    if body.to_user_id == user.id:
        raise invalid("self_signal", "Cannot signal yourself.")
    # Prune stale signals.
    db.execute(delete(RadioSignal).where(RadioSignal.created_at < now() - SIGNAL_TTL))
    sig = RadioSignal(
        event_id=e.id,
        channel=ch,
        from_user_id=user.id,
        to_user_id=body.to_user_id,
        kind=body.kind,
        payload=body.payload,
    )
    db.add(sig)
    db.commit()
    return {"id": sig.id}


@router.get("/signals")
def poll_signals(event_id: int, user: Me, db: DB, channel: str = "all", after: int = 0):
    e, role = _crew_event(db, user, event_id)
    ch = _check_channel(channel, role)
    rows = db.scalars(
        select(RadioSignal)
        .where(
            RadioSignal.event_id == e.id,
            RadioSignal.channel == ch,
            RadioSignal.to_user_id == user.id,
            RadioSignal.id > after,
        )
        .order_by(RadioSignal.id)
        .limit(50)
    ).all()
    return [{
        "id": s.id,
        "from_user_id": s.from_user_id,
        "kind": s.kind,
        "payload": s.payload,
    } for s in rows]
