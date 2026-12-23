"""Paying for tickets and extras, receipts, refunds, and what the organisers see."""
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from ..core.db import now
from ..core.errors import AppError, conflict, invalid, not_found
from ..core.idempotency import Key, once
from ..core.permissions import INSIDE, MANAGE, event_role, get_event
from ..core.security import DB, Me
from ..models import Event, Extra, Payment, Registration
from ..services import tickets
from ..services.planning import lock_event
from .clubs import get_or_404
from .photos import open_event

router = APIRouter(tags=["payments"])
EACH = 5  # of one extra, per person


def payment_out(p: Payment, *, who: bool = False) -> dict:
    late = p.status == "pending" and p.holds_until < now()
    return {"id": p.id, "code": p.code, "label": p.label, "amount": p.amount, "status": "expired" if late else p.status,
            "method": tickets.METHODS.get(p.method, ""), "problem": p.problem, "holds_until": p.holds_until, "created_at": p.created_at,
            "paid_at": p.paid_at, "refunded_at": p.refunded_at, "handed_over_at": p.handed_over_at, "is_ticket": p.registration_id is not None,
            "event": {"id": p.event.id, "name": p.event.name, "starts_at": p.event.starts_at}, "practice": tickets.provider.name == "practice",
            **({"by": p.user.name} if who else {})}


def _mine(db, user, payment_id: int) -> Payment:
    p = db.get(Payment, payment_id)
    if p is None or p.user_id != user.id:
        raise not_found("payment")
    return p


@router.get("/me/payments")
def my_payments(user: Me, db: DB):
    return [payment_out(p) for p in db.scalars(select(Payment).where(Payment.user_id == user.id).order_by(Payment.id.desc()))]


@router.get("/me/payments/{payment_id}")
def receipt(payment_id: int, user: Me, db: DB):
    return payment_out(_mine(db, user, payment_id)) | {"name": user.name}


class Pay(BaseModel):
    method: Literal["upi", "card", "netbanking", "wallet"]
    decline: bool = False  # practise what happens when the bank says no


@router.post("/me/payments/{payment_id}/pay")
def pay(payment_id: int, body: Pay, user: Me, db: DB):
    p = _mine(db, user, payment_id)
    e = lock_event(db, db.get(Event, p.event_id))
    try:
        tickets.pay(db, e, p, body.method, body.decline)
    except AppError as no:
        if no.code == "too_late":
            tickets.release_late(db, e)
            tickets.promote(db, e)
        db.commit()  # keep the reason it failed, so the screen can still say it later
        raise
    db.commit()
    return payment_out(p)


@router.post("/me/payments/{payment_id}/drop")
def drop(payment_id: int, user: Me, db: DB):
    """Changed their mind before paying for an extra. Tickets are given up from the event itself."""
    p = _mine(db, user, payment_id)
    e = lock_event(db, db.get(Event, p.event_id))
    db.refresh(p, with_for_update=True)
    if p.status != "pending":
        raise conflict("already_done", "This one is already settled.")
    tickets.undo(db, p, "")
    if p.registration_id:
        db.get(Registration, p.registration_id).status = "cancelled"
        db.flush()
        tickets.promote(db, e)
    db.commit()
    return {"ok": True}


# ---- extras

@router.get("/events/{event_id}/extras")
def extras(event_id: int, user: Me, db: DB):
    e = open_event(db, user, event_id)
    manage = event_role(db, user, e) in MANAGE
    q = select(Extra).where(Extra.event_id == e.id).order_by(Extra.id)
    return [{"id": x.id, "name": x.name, "price": x.price, "left": tickets.left(db, x), "on_sale": x.on_sale, **({"stock": x.stock} if manage else {})}
            for x in db.scalars(q if manage else q.where(Extra.on_sale))]


class NewExtra(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    price: int = Field(ge=1, le=10_000)
    stock: int = Field(ge=1, le=20_000)


@router.post("/events/{event_id}/extras", status_code=201)
def add_extra(event_id: int, body: NewExtra, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    x = Extra(event_id=e.id, **body.model_dump())
    db.add(x)
    db.commit()
    return {"id": x.id}


@router.post("/events/{event_id}/extras/{extra_id}/on-sale")
def set_on_sale(event_id: int, extra_id: int, on: bool, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    get_or_404(db, Extra, extra_id, "extra", event_id=e.id).on_sale = on
    db.commit()
    return {"ok": True}


@router.post("/events/{event_id}/extras/{extra_id}/buy", status_code=201)
def buy_extra(event_id: int, extra_id: int, user: Me, db: DB, key: Key = None):
    e = open_event(db, user, event_id)

    def work():
        lock_event(db, e)
        if e.status not in ("approved", "live"):
            raise conflict("not_on", "This event isn't selling anything right now.")
        x = get_or_404(db, Extra, extra_id, "extra", event_id=e.id)
        tickets.release_late(db, e)
        if not x.on_sale or tickets.left(db, x) < 1:
            raise conflict("sold_out", f"{x.name} just sold out.")
        mine = db.scalars(select(Payment).where(
            Payment.extra_id == x.id, Payment.user_id == user.id, Payment.status.in_(("pending", "paid")))).all()
        if waiting := next((p for p in mine if p.status == "pending"), None):
            return {"payment_id": waiting.id}
        if len(mine) >= EACH:
            raise conflict("enough", f"That's {EACH} already. Leave some for others.")
        return {"payment_id": tickets.start_payment(db, e, user.id, f"{x.name}, {e.name}", x.price, extra_id=x.id).id}

    return once(db, user, key, work)


# ---- for the organisers

@router.get("/events/{event_id}/payments")
def event_payments(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE, "faculty")
    rows = db.scalars(select(Payment).where(Payment.event_id == e.id, Payment.status.in_(("paid", "refunded"))).order_by(Payment.paid_at.desc())).all()
    return {"price": e.price, "total": sum(p.amount for p in rows if p.status == "paid"), "refunded": sum(p.amount for p in rows if p.status == "refunded"),
            "waiting": db.scalar(select(func.count()).select_from(Payment).where(
                Payment.event_id == e.id, Payment.status == "pending", Payment.holds_until > now())),
            "practice": tickets.provider.name == "practice", "payments": [payment_out(p, who=True) for p in rows]}


class Refund(BaseModel):
    reason: str = Field(min_length=3, max_length=200)


@router.post("/events/{event_id}/payments/{payment_id}/refund")
def refund(event_id: int, payment_id: int, body: Refund, user: Me, db: DB):
    e = lock_event(db, get_event(db, user, event_id, *MANAGE))
    p = get_or_404(db, Payment, payment_id, "payment", event_id=e.id)
    db.refresh(p, with_for_update=True)
    if p.status != "paid":
        raise conflict("already_done", "This isn't a finished payment, so there's nothing to give back.")
    if p.handed_over_at:
        raise conflict("handed_over", "They already have it. Get it back first.")
    r = db.get(Registration, p.registration_id) if p.registration_id else None
    if r and r.checked_in_at:
        raise conflict("already_in", "They already came in with this ticket.")
    tickets.undo(db, p, body.reason, actor_id=user.id)
    if r:
        r.status = "cancelled"
        db.flush()
        tickets.promote(db, e)
    db.commit()
    return {"ok": True}


class HandOver(BaseModel):
    code: str = Field(max_length=40)


@router.post("/events/{event_id}/hand-over")
def hand_over(event_id: int, body: HandOver, user: Me, db: DB):
    """At the stall: type the receipt code, give them their thing, and the receipt can't be used again."""
    e = get_event(db, user, event_id, *INSIDE)
    p = db.scalar(select(Payment).where(Payment.event_id == e.id, Payment.code == body.code.strip().upper()).with_for_update())
    if p is None or p.status != "paid":
        raise not_found("paid receipt")
    if p.registration_id:
        raise invalid("That's a ticket. Scan it at the door instead.")
    if p.handed_over_at:
        raise conflict("handed_over", f"{p.user.name} already collected this.", at=p.handed_over_at.isoformat())
    p.handed_over_at = now()
    db.commit()
    return {"name": p.user.name, "label": p.label}
