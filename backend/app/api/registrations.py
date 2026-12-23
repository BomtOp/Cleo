"""Tickets for people attending: capacity, waitlist and check-in at the door."""
import secrets
from io import BytesIO

import segno
from fastapi import APIRouter, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from ..core.db import now
from ..core.errors import conflict, not_found
from ..core.permissions import get_event
from ..core.security import DB, Me
from ..models import Event, Registration
from ..services.notify import tell
from ..services.planning import lock_event

router = APIRouter(tags=["registrations"])


def _count(db, event_id: int) -> int:
    return db.scalar(select(func.count()).select_from(Registration).where(
        Registration.event_id == event_id, Registration.status == "confirmed"))


@router.post("/events/{event_id}/register", status_code=201)
def register(event_id: int, user: Me, db: DB):
    # The event row is locked, so the last seat goes to exactly one person.
    e = lock_event(db, get_event(db, user, event_id))
    if e.status not in ("approved", "live") or not e.registration_open:
        raise conflict("registration_closed", "Registration isn't open.")
    r = db.scalar(select(Registration).where(Registration.event_id == e.id, Registration.user_id == user.id))
    if r and r.status != "cancelled":
        return ticket_out(e, r)
    status = "confirmed" if _count(db, e.id) < e.capacity else "waitlisted"
    if r:
        r.status, r.created_at = status, now()  # coming back means joining at the end of the line
    else:
        r = Registration(event_id=e.id, user_id=user.id, status=status, ticket_code=secrets.token_urlsafe(9))
        db.add(r)
    db.commit()
    return ticket_out(e, r)


@router.delete("/events/{event_id}/register")
def cancel_registration(event_id: int, user: Me, db: DB):
    e = lock_event(db, get_event(db, user, event_id))
    r = db.scalar(select(Registration).where(
        Registration.event_id == e.id, Registration.user_id == user.id, Registration.status != "cancelled"))
    if r is None:
        raise not_found("registration")
    if r.checked_in_at:
        raise conflict("already_in", "You've already checked in.")
    r.status = "cancelled"
    db.flush()
    promote(db, e)
    db.commit()
    return {"ok": True}


def promote(db, e: Event) -> None:
    """Give freed seats to the longest-waiting people. Call with the event locked."""
    free = e.capacity - _count(db, e.id)
    if free <= 0 or not e.registration_open:
        return
    for r in db.scalars(select(Registration).where(
            Registration.event_id == e.id, Registration.status == "waitlisted")
            .order_by(Registration.created_at, Registration.id).limit(free)):
        r.status = "confirmed"
        tell(db, [r.user_id], f"You're in! A seat opened up at {e.name}", link="/me/tickets", event_id=e.id)


def ticket_out(e: Event, r: Registration) -> dict:
    return {"event": {"id": e.id, "name": e.name, "starts_at": e.starts_at}, "status": r.status,
            "code": r.ticket_code if r.status == "confirmed" else None, "checked_in_at": r.checked_in_at}


@router.get("/me/tickets")
def my_tickets(user: Me, db: DB):
    return [ticket_out(e, r) for r, e in db.execute(select(Registration, Event).join(Event).where(
        Registration.user_id == user.id, Registration.status != "cancelled").order_by(Event.starts_at))]


@router.get("/me/tickets/{code}/qr.svg")
def ticket_qr(code: str, user: Me, db: DB):
    if not db.scalar(select(Registration.id).where(Registration.ticket_code == code, Registration.user_id == user.id)):
        raise not_found("ticket")
    out = BytesIO()
    # make_qr, not make: for short text segno picks a Micro QR, which most phone cameras can't read.
    segno.make_qr(code, error="m").save(out, kind="svg", omitsize=True, xmldecl=False, dark="#1B1830", light="#FFFFFF")
    return Response(out.getvalue(), media_type="image/svg+xml", headers={"Cache-Control": "private, max-age=3600"})


class Scan(BaseModel):
    code: str = Field(max_length=40)


@router.post("/events/{event_id}/check-in")
def door_check_in(event_id: int, body: Scan, user: Me, db: DB):
    e = get_event(db, user, event_id, "lead", "organiser", "crew")
    r = db.scalar(select(Registration).where(
        Registration.event_id == e.id, Registration.ticket_code == body.code.strip()).with_for_update())
    if r is None or r.status != "confirmed":
        raise not_found("ticket for this event")
    if r.checked_in_at:
        raise conflict("already_in", f"{r.user.name}'s ticket was already used.", at=r.checked_in_at.isoformat())
    r.checked_in_at = now()
    db.commit()
    return {"name": r.user.name, "checked_in_at": r.checked_in_at}


@router.get("/events/{event_id}/registrations")
def list_registrations(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, "lead", "organiser")
    return [{"id": r.id, "name": r.user.name, "status": r.status, "checked_in_at": r.checked_in_at}
            for r in db.scalars(select(Registration).where(Registration.event_id == e.id, Registration.status != "cancelled")
                                .order_by(Registration.status, Registration.id))]
