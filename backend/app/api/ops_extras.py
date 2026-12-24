"""Mission Control, Global Quick Jump Search, Fast Walk-in Door Counter, My Schedule Bookmarks, and Event Recap."""
from datetime import timedelta

from fastapi import APIRouter
from sqlalchemy import func, or_, select

from ..core.db import now
from ..core.errors import conflict
from ..core.permissions import MANAGE, event_role, get_event
from ..core.security import DB, Me
from ..models import (
    AlertReceipt,
    Cheer,
    Club,
    Event,
    EventAlert,
    Idea,
    Incident,
    LiveQuestion,
    Photo,
    RadioPresence,
    RadioTransmission,
    Registration,
    RunItem,
    SessionBookmark,
    Speaker,
    Task,
)
from .clubs import get_or_404
from .photos import open_event

router = APIRouter(tags=["ops_extras"])


# ---- 1. Live Ops Mission Control

@router.get("/events/{event_id}/mission-control")
def mission_control(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    ts = now()

    total_reg = db.scalar(select(func.count(Registration.id)).where(
        Registration.event_id == e.id, Registration.status == "confirmed")) or 0
    checked_in = db.scalar(select(func.count(Registration.id)).where(
        Registration.event_id == e.id, Registration.status == "confirmed", Registration.checked_in_at.is_not(None))) or 0

    tasks = db.scalars(select(Task).where(Task.event_id == e.id)).all()
    task_counts = {"done": 0, "active": 0, "blocked": 0, "open": 0}
    for t in tasks:
        if t.status in ("completed", "verified"):
            task_counts["done"] += 1
        elif t.status == "blocked":
            task_counts["blocked"] += 1
        elif t.status in ("in_progress", "accepted"):
            task_counts["active"] += 1
        else:
            task_counts["open"] += 1

    open_incidents = db.scalars(
        select(Incident).where(Incident.event_id == e.id, Incident.status.not_in(("resolved", "closed")))
        .order_by(Incident.id.desc()).limit(10)
    ).all()

    active_alerts = db.scalars(
        select(EventAlert).where(EventAlert.event_id == e.id, EventAlert.cleared_at.is_(None))
    ).all()
    unacked_total = 0
    if active_alerts:
        aids = [a.id for a in active_alerts]
        unacked_total = db.scalar(select(func.count()).where(
            AlertReceipt.alert_id.in_(aids), AlertReceipt.acked_at.is_(None))) or 0

    radio_cutoff = ts - timedelta(seconds=90)
    radio_online = db.scalar(select(func.count()).where(
        RadioPresence.event_id == e.id, RadioPresence.seen_at >= radio_cutoff)) or 0
    radio_in_call = db.scalar(select(func.count()).where(
        RadioPresence.event_id == e.id, RadioPresence.seen_at >= radio_cutoff, RadioPresence.in_call.is_(True))) or 0

    return {
        "event": {"id": e.id, "name": e.name, "status": e.status, "capacity": e.capacity},
        "door": {
            "confirmed": total_reg,
            "checked_in": checked_in,
            "pct": round((checked_in / total_reg) * 100) if total_reg else 0,
        },
        "tasks": task_counts,
        "incidents": [{"id": i.id, "title": i.title, "kind": i.kind, "status": i.status} for i in open_incidents],
        "alerts": {"active": len(active_alerts), "unacked_receipts": unacked_total},
        "radio": {"online": radio_online, "in_call": radio_in_call},
    }


# ---- 2. Fast Walk-in Door Counter

@router.post("/events/{event_id}/door/walk-in", status_code=201)
def fast_walk_in(event_id: int, user: Me, db: DB):
    """One-tap walk-in check-in for crowded gates when a guest hasn't pre-registered."""
    e = get_event(db, user, event_id, *MANAGE)
    if e.status not in ("approved", "live", "wrap_up"):
        raise conflict("not_open", "The door isn't open for this event yet.")
    confirmed = db.scalar(select(func.count(Registration.id)).where(
        Registration.event_id == e.id, Registration.status == "confirmed")) or 0
    if e.capacity and confirmed >= e.capacity:
        raise conflict("full", "Event is at full capacity.")
    import secrets
    reg = Registration(
        event_id=e.id,
        user_id=user.id,
        status="confirmed",
        ticket_code=f"WALK-{secrets.token_hex(4).upper()}",
        checked_in_at=now(),
    )
    db.add(reg)
    db.commit()
    return {"id": reg.id, "ticket_code": reg.ticket_code, "checked_in": confirmed + 1}


# ---- 3. Global Quick Jump Search

@router.get("/search")
def global_search(user: Me, db: DB, q: str = ""):
    term = q.strip()
    like = f"%{term}%" if term else "%"

    clubs = db.scalars(
        select(Club)
        .where(Club.institution_id == user.institution_id, or_(Club.name.ilike(like), Club.tagline.ilike(like)))
        .order_by(Club.name)
        .limit(8)
    ).all()

    events = db.scalars(
        select(Event)
        .where(
            Event.institution_id == user.institution_id,
            Event.status.not_in(("draft",)),
            or_(Event.name.ilike(like), Event.summary.ilike(like)),
        )
        .order_by(Event.starts_at.desc())
        .limit(8)
    ).all()

    speakers = db.scalars(
        select(Speaker)
        .join(Event)
        .where(
            Event.institution_id == user.institution_id,
            or_(Speaker.name.ilike(like), Speaker.organisation.ilike(like), Speaker.designation.ilike(like)),
        )
        .order_by(Speaker.name)
        .limit(6)
    ).all()

    return {
        "q": term,
        "clubs": [{"id": c.id, "name": c.name, "tagline": c.tagline} for c in clubs],
        "events": [{"id": e.id, "name": e.name, "status": e.status, "slug": e.slug} for e in events],
        "speakers": [{"id": s.id, "event_id": s.event_id, "name": s.name, "organisation": s.organisation} for s in speakers],
    }


# ---- 4. My Schedule Bookmarks

@router.get("/events/{event_id}/my-schedule")
def my_schedule(event_id: int, user: Me, db: DB):
    e = open_event(db, user, event_id)
    ids = db.scalars(
        select(SessionBookmark.run_item_id)
        .join(RunItem)
        .where(RunItem.event_id == e.id, SessionBookmark.user_id == user.id)
    ).all()
    return {"bookmarked_ids": list(ids)}


@router.post("/events/{event_id}/schedule/{item_id}/bookmark")
def toggle_bookmark(event_id: int, item_id: int, user: Me, db: DB):
    e = open_event(db, user, event_id)
    get_or_404(db, RunItem, item_id, "session", event_id=e.id)
    bm = db.get(SessionBookmark, (item_id, user.id))
    if bm:
        db.delete(bm)
        saved = False
    else:
        db.add(SessionBookmark(run_item_id=item_id, user_id=user.id))
        saved = True
    db.commit()
    return {"bookmarked": saved}


# ---- 5. Shareable Event Recap ("Wrapped")

@router.get("/events/{event_id}/recap")
def event_recap(event_id: int, user: Me, db: DB):
    e = open_event(db, user, event_id)
    is_org = event_role(db, user, e) in MANAGE

    my_photos = db.scalar(select(func.count(Photo.id)).where(
        Photo.event_id == e.id, Photo.user_id == user.id, Photo.kind == "album")) or 0
    my_cheers = db.scalar(select(func.coalesce(func.sum(Cheer.count), 0)).join(RunItem).where(
        RunItem.event_id == e.id, Cheer.user_id == user.id)) or 0
    my_questions = db.scalar(select(func.count(LiveQuestion.id)).where(
        LiveQuestion.event_id == e.id, LiveQuestion.user_id == user.id)) or 0
    my_bookmarks = db.scalar(select(func.count(SessionBookmark.run_item_id)).join(RunItem).where(
        RunItem.event_id == e.id, SessionBookmark.user_id == user.id)) or 0

    total_reg = db.scalar(select(func.count(Registration.id)).where(
        Registration.event_id == e.id, Registration.status == "confirmed")) or 0
    checked_in = db.scalar(select(func.count(Registration.id)).where(
        Registration.event_id == e.id, Registration.status == "confirmed", Registration.checked_in_at.is_not(None))) or 0
    total_photos = db.scalar(select(func.count(Photo.id)).where(
        Photo.event_id == e.id, Photo.kind == "album", Photo.hidden.is_(False))) or 0
    incidents_resolved = db.scalar(select(func.count(Incident.id)).where(
        Incident.event_id == e.id, Incident.status.in_(("resolved", "closed")))) or 0
    radio_tx = db.scalar(select(func.count(RadioTransmission.id)).where(
        RadioTransmission.event_id == e.id)) or 0
    top_idea = db.scalar(select(Idea.text).where(Idea.event_id == e.id).order_by(Idea.id.desc()).limit(1))

    return {
        "event": {"id": e.id, "name": e.name, "slug": e.slug, "status": e.status},
        "me": {
            "name": user.name,
            "photos_shared": my_photos,
            "cheers_given": int(my_cheers),
            "questions_asked": my_questions,
            "sessions_saved": my_bookmarks,
        },
        "event_stats": {
            "going": total_reg,
            "checked_in": checked_in,
            "photos": total_photos,
            "incidents_resolved": incidents_resolved if is_org else None,
            "radio_transmissions": radio_tx if is_org else None,
            "top_idea": top_idea,
        },
    }
