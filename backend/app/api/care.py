"""Looking after people: alerts for everyone, numbers to call, urgent help and the complaint box."""
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import or_, select

from ..core.db import now
from ..core.errors import conflict, forbidden, invalid
from ..core.history import record
from ..core.idempotency import Key, once
from ..core.permissions import MANAGE, event_role, get_event
from ..core.security import DB, Me
from ..models import Complaint, Event, EventAlert, Helpline, User
from ..services import recovery
from ..services.alerts import announce, showing
from ..services.crew import organisers
from ..services.notify import tell
from .clubs import get_or_404
from .identity import _throttle
from .photos import open_event

router = APIRouter(prefix="/events/{event_id}", tags=["care"])


# ---- alerts

class NewAlert(BaseModel):
    kind: Literal["delay", "emergency", "news"]
    audience: str = Field("everyone", max_length=60)
    title: str = Field(min_length=3, max_length=120)
    body: str = Field("", max_length=400)


@router.get("/alerts")
def alerts(event_id: int, user: Me, db: DB):
    e = open_event(db, user, event_id)
    can_manage = event_role(db, user, e) in MANAGE
    return showing(db, e, user_id=user.id, include_unacked=can_manage)


@router.get("/alerts/teams")
def alert_teams(event_id: int, user: Me, db: DB):
    from ..models import Task
    e = get_event(db, user, event_id, *MANAGE)
    rows = db.scalars(select(Task.team).where(Task.event_id == e.id, Task.team != "").distinct().order_by(Task.team)).all()
    return rows


@router.post("/alerts", status_code=201)
def send_alert(event_id: int, body: NewAlert, user: Me, db: DB, key: Key = None):
    e = get_event(db, user, event_id, *MANAGE)
    if e.status not in ("approved", "live", "wrap_up"):
        raise conflict("not_announced", "Nobody is coming to this event yet, so there's no one to tell.")
    audience = body.audience.strip() or "everyone"
    if audience not in ("everyone", "checked_in", "crew", "organisers") and not audience.startswith("team:"):
        raise invalid("bad_audience", "Pick who should get this message.")
    _throttle(f"alert:{e.id}", 10, 600)
    return once(db, user, key, lambda: {
        "id": announce(db, e, body.kind, body.title.strip(), body.body.strip(), actor_id=user.id, audience=audience).id
    })


@router.post("/alerts/{alert_id}/ack")
def ack_alert(event_id: int, alert_id: int, user: Me, db: DB):
    from ..models import AlertReceipt
    e = open_event(db, user, event_id)
    get_or_404(db, EventAlert, alert_id, "alert", event_id=e.id)
    rec = db.get(AlertReceipt, (alert_id, user.id))
    if rec is None:
        rec = AlertReceipt(alert_id=alert_id, user_id=user.id, acked_at=now())
        db.add(rec)
    elif rec.acked_at is None:
        rec.acked_at = now()
    db.commit()
    return {"ok": True}


@router.post("/alerts/{alert_id}/ping")
def ping_unacked(event_id: int, alert_id: int, user: Me, db: DB):
    from ..models import AlertReceipt
    from ..services.push import send_push
    e = get_event(db, user, event_id, *MANAGE)
    a = get_or_404(db, EventAlert, alert_id, "alert", event_id=e.id)
    if a.cleared_at is not None:
        raise conflict("cleared", "This alert has already been taken down.")
    _throttle(f"ping:{a.id}", 3, 300)
    unacked = db.scalars(select(AlertReceipt).where(AlertReceipt.alert_id == a.id, AlertReceipt.acked_at.is_(None))).all()
    if not unacked:
        return {"pinged": 0}
    target_ids = [r.user_id for r in unacked]
    ts = now()
    for r in unacked:
        r.pinged_at = ts
    head = f"Reminder: {a.title}"
    tell(db, target_ids, head, a.body or "Please confirm you saw this update.", link=f"/events/{e.id}", event_id=e.id, needs_ack=True)
    send_push(db, target_ids, head, a.body or e.name, link=f"/events/{e.id}")
    db.commit()
    return {"pinged": len(target_ids)}


@router.post("/alerts/{alert_id}/clear")
def clear_alert(event_id: int, alert_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    a = get_or_404(db, EventAlert, alert_id, "alert", event_id=e.id)
    if a.cleared_at is None:
        a.cleared_at = now()
        record(db, "alert", a, f"Took down: {a.title}", actor_id=user.id, event_id=e.id, to_state="cleared")
        db.commit()
    return {"ok": True}


# ---- help

def lines(db, e: Event) -> list[dict]:
    """The event's own numbers first, then the campus ones."""
    rows = db.scalars(select(Helpline).where(Helpline.institution_id == e.institution_id, or_(
        Helpline.event_id == e.id, Helpline.event_id.is_(None))).order_by(Helpline.event_id.is_(None), Helpline.id))
    return [{"id": h.id, "label": h.label, "phone": h.phone, "campus": h.event_id is None} for h in rows]


def complaint_out(c: Complaint) -> dict:
    return {"id": c.id, "about": c.about, "text": c.text, "status": c.status, "reply": c.reply, "created_at": c.created_at,
            "by": c.user.name if c.user else None}


@router.get("/help")
def help_desk(event_id: int, user: Me, db: DB):
    e = open_event(db, user, event_id)
    # Crew can't read complaints: some of them will be about crew.
    may_read = event_role(db, user, e) in ("lead", "organiser", "faculty")
    q = select(Complaint).where(Complaint.event_id == e.id).order_by((Complaint.status == "sorted"), Complaint.id.desc())
    return {"lines": lines(db, e), "can_manage": event_role(db, user, e) in MANAGE,
            "mine": [complaint_out(c) for c in db.scalars(q.where(Complaint.user_id == user.id))],
            "inbox": [complaint_out(c) for c in db.scalars(q)] if may_read else None}


class NewLine(BaseModel):
    label: str = Field(min_length=2, max_length=60)
    phone: str = Field(pattern=r"^\+?[0-9][0-9 ]{1,17}$")


@router.post("/help/lines", status_code=201)
def add_line(event_id: int, body: NewLine, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    if len(lines(db, e)) >= 15:
        raise conflict("too_many", "That's plenty of numbers. Remove one first.")
    db.add(Helpline(institution_id=e.institution_id, event_id=e.id, **body.model_dump()))
    db.commit()
    return {"ok": True}


@router.delete("/help/lines/{line_id}")
def remove_line(event_id: int, line_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    db.delete(get_or_404(db, Helpline, line_id, "number", event_id=e.id))
    db.commit()
    return {"ok": True}


class Urgent(BaseModel):
    what: Literal["hurt", "unsafe", "lost"]
    where: str = Field(min_length=2, max_length=120)
    note: str = Field("", max_length=300)


URGENT = {"hurt": "Someone's hurt", "unsafe": "Someone feels unsafe", "lost": "Someone's lost"}


@router.post("/help/urgent", status_code=201)
def urgent(event_id: int, body: Urgent, user: Me, db: DB, key: Key = None):
    """Anyone there can raise this. It becomes a problem on the organisers' quad, and they have to say they saw it."""
    e = open_event(db, user, event_id)
    if e.status not in ("live", "wrap_up"):
        raise conflict("not_on", "This event isn't running now. Call a number on this page instead.")

    def work():
        i = recovery.report(db, e, {"kind": "other", "severity": "high" if body.what == "lost" else "critical",
                                    "title": f"{URGENT[body.what]}: {body.where.strip()}",
                                    "description": f"{body.note.strip()} Raised by {user.name}.".strip()}, actor_id=user.id, trusted=False)
        return {"id": i.id}

    return once(db, user, key, work)


# ---- complaint box

class NewComplaint(BaseModel):
    about: Literal["people", "safety", "food", "crowd", "clean", "other"]
    text: str = Field(min_length=5, max_length=1500)
    anonymous: bool = False


@router.post("/complaints", status_code=201)
def complain(event_id: int, body: NewComplaint, user: Me, db: DB, key: Key = None):
    e = open_event(db, user, event_id)
    _throttle(f"complaint:{user.id}", 5, 600)
    # An idempotency row would tie the person to the time of an anonymous complaint, so those go without one.
    if body.anonymous:
        key = None

    def work():
        c = Complaint(event_id=e.id, user_id=None if body.anonymous else user.id, about=body.about, text=body.text.strip())
        db.add(c)
        db.flush()
        tell(db, organisers(db, e), "New in the complaint box", c.text[:140], link=f"/events/{e.id}/help", event_id=e.id,
             needs_ack=body.about in ("people", "safety"))
        return {"id": c.id}

    return once(db, user, key, work)


class Handled(BaseModel):
    status: Literal["looking", "sorted"]
    reply: str = Field("", max_length=500)


@router.post("/complaints/{complaint_id}")
def handle_complaint(event_id: int, complaint_id: int, body: Handled, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    c = get_or_404(db, Complaint, complaint_id, "complaint", event_id=e.id)
    if c.user_id == user.id:
        raise forbidden("Someone else has to answer your own complaint.")
    if body.status == "sorted" and not body.reply.strip() and not c.reply:
        raise invalid("Say what you did about it.")
    c.status, c.reply = body.status, body.reply.strip() or c.reply
    if c.user_id:
        tell(db, [c.user_id], "Your complaint is sorted" if body.status == "sorted" else "An organiser is looking into it",
             c.reply, link=f"/events/{e.id}/help", event_id=e.id)
    db.commit()
    return complaint_out(c)
