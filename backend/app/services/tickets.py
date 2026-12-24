"""Seats and money. Every function here expects the event row to be locked, so two people can't get the last seat."""
import secrets
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..core.db import now
from ..core.errors import AppError, conflict
from ..core.history import audit
from ..models import Event, Extra, Payment, Registration
from .notify import tell

TO_PAY = timedelta(minutes=10)
FROM_WAITLIST = timedelta(hours=6)  # they aren't looking at the screen when a seat opens
METHODS = {"upi": "UPI", "card": "Card", "netbanking": "Net banking", "wallet": "Wallet"}


class PracticeMoney:
    """Stands in for a payment company. No money moves and no card details are ever asked for.

    A real one (Razorpay, say) would open its own page for the details, then call us back with a signed
    message. That callback would end in the same `pay` below, which is why `pay` is safe to call twice.
    """

    name = "practice"

    def charge(self, p: Payment, method: str, decline: bool) -> str:
        if decline:
            raise AppError(402, "declined", f"{METHODS[method]} said no. Nothing was taken. Try again or pick another way to pay.")
        return f"practice_{secrets.token_hex(6)}"

    def refund(self, p: Payment) -> None:
        pass


provider = PracticeMoney()


def taken(db: Session, event_id: int) -> int:
    """Seats that are gone. Held while someone pays counts too, and so do people let in without a ticket."""
    return db.scalar(select(func.count()).select_from(Registration).where(
        Registration.event_id == event_id, Registration.status.in_(("confirmed", "held")))) + walked_in(db, event_id)


def walked_in(db: Session, event_id: int) -> int:
    return db.scalar(select(Event.walk_ins).where(Event.id == event_id)) or 0


def came(db: Session, event_id: int) -> int:
    """Everyone who got through the door, with a ticket or without."""
    return db.scalar(select(func.count()).select_from(Registration).where(
        Registration.event_id == event_id, Registration.status == "confirmed", Registration.checked_in_at.is_not(None))) + walked_in(db, event_id)


def start_payment(db: Session, e: Event, user_id: int, label: str, amount: int, hold: timedelta = TO_PAY, **what) -> Payment:
    p = Payment(code=f"CLEO-{secrets.token_hex(4).upper()}", event_id=e.id, user_id=user_id, label=label, amount=amount,
                status="pending", holds_until=now() + hold, **what)
    db.add(p)
    db.flush()
    return p


def give_seat(db: Session, e: Event, r: Registration, hold: timedelta = TO_PAY) -> None:
    """A free event confirms at once. A paid one holds the seat until the money arrives or time runs out."""
    r.status = "held" if e.price else "confirmed"
    db.add(r)
    db.flush()
    if e.price:
        start_payment(db, e, r.user_id, f"Ticket for {e.name}", e.price, hold, registration_id=r.id)


def release_late(db: Session, e: Event) -> int:
    """Let go of seats and extras nobody paid for in time."""
    late = db.scalars(select(Payment).where(
        Payment.event_id == e.id, Payment.status == "pending", Payment.holds_until < now()).with_for_update()).all()
    for p in late:
        p.status = "expired"
        if p.registration_id:
            db.get(Registration, p.registration_id).status = "cancelled"
            tell(db, [p.user_id], f"Your seat at {e.name} was let go", "It wasn't paid for in time. You can try again if there's room.",
                 link=f"/events/{e.id}", event_id=e.id)
    db.flush()
    return len(late)


def promote(db: Session, e: Event) -> None:
    """Give freed seats to the longest-waiting people."""
    free = e.capacity - taken(db, e.id)
    if free <= 0 or not e.registration_open or e.status not in ("approved", "live"):
        return
    hold = max(TO_PAY, min(FROM_WAITLIST, (e.starts_at - now()) / 2))
    for r in db.scalars(select(Registration).where(
            Registration.event_id == e.id, Registration.status == "waitlisted")
            .order_by(Registration.created_at, Registration.id).limit(free)).all():
        give_seat(db, e, r, hold)
        if r.status == "held":
            minutes = int(hold.total_seconds() // 60)
            tell(db, [r.user_id], f"A seat opened up at {e.name}",
                 f"Pay in the next {f'{minutes // 60} hours' if minutes >= 120 else f'{minutes} minutes'} to keep it.", link="/me/payments", event_id=e.id)
        else:
            tell(db, [r.user_id], f"You're in! A seat opened up at {e.name}", link="/me/tickets", event_id=e.id)


def pay(db: Session, e: Event, p: Payment, method: str, decline: bool = False) -> Payment:
    db.refresh(p, with_for_update=True)
    if p.status == "paid":
        return p  # a double tap, or the payment company telling us twice
    if p.status != "pending" or p.holds_until < now():
        raise conflict("too_late", "This wasn't paid in time, so it was let go. Start again if there's still room.")
    if e.status not in ("approved", "live"):
        raise conflict("not_on", "This event isn't taking payments any more.")
    p.method = method
    try:
        p.reference = provider.charge(p, method, decline)
    except AppError as no:
        p.problem = no.message
        raise
    p.status, p.paid_at, p.problem = "paid", now(), ""
    if p.registration_id:
        db.get(Registration, p.registration_id).status = "confirmed"
    tell(db, [p.user_id], f"Paid: {p.label}", f"₹{p.amount:,} by {METHODS[method]}. Receipt {p.code}.",
         link=f"/me/payments/{p.id}", event_id=e.id)
    return p


def undo(db: Session, p: Payment, why: str, *, actor_id: int | None = None) -> None:
    """Give the money back, or drop a payment that never finished. The seat is the caller's to free."""
    if p.status == "pending":
        p.status = "expired"
    elif p.status == "paid":
        provider.refund(p)
        p.status, p.refunded_at = "refunded", now()
        tell(db, [p.user_id], f"₹{p.amount:,} back to you", f"{p.label}. {why}", link=f"/me/payments/{p.id}", event_id=p.event_id)
        audit(db, "refund", "payment", p.id, f"{p.code}, ₹{p.amount:,}: {why}", actor_id=actor_id, event_id=p.event_id)


def ticket_payment(db: Session, r: Registration) -> Payment | None:
    return db.scalar(select(Payment).where(Payment.registration_id == r.id, Payment.status.in_(("pending", "paid"))))


def left(db: Session, x: Extra) -> int:
    return max(0, x.stock - db.scalar(select(func.count()).select_from(Payment).where(
        Payment.extra_id == x.id, Payment.status.in_(("pending", "paid")))))
