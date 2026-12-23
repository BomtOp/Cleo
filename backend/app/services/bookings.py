"""Venues and equipment. The friendly check comes first; the exclusion constraint has the last word."""
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.errors import conflict
from ..core.history import move, record
from ..models import Booking, Club, ClubMembership, Event, Resource
from .notify import tell


def clashes(db: Session, resource_id: int, starts_at: datetime, ends_at: datetime,
            ignore: set[int] = frozenset()) -> list[Booking]:
    return [b for b in db.scalars(select(Booking).where(
        Booking.resource_id == resource_id, Booking.status == "confirmed",
        Booking.starts_at < ends_at, Booking.ends_at > starts_at)) if b.id not in ignore]


def alternatives(db: Session, resource: Resource, starts_at: datetime, ends_at: datetime,
                 min_capacity: int | None = None) -> list[Resource]:
    """Same category, working, big enough and free. The smallest that fits comes first."""
    options = db.scalars(select(Resource).where(
        Resource.institution_id == resource.institution_id, Resource.category == resource.category,
        Resource.id != resource.id, Resource.status == "ok"))
    free = [r for r in options if not clashes(db, r.id, starts_at, ends_at)
            and (not min_capacity or (r.capacity or 0) >= min_capacity)]
    return sorted(free, key=lambda r: (r.capacity or 0, r.name))


def needs_owner_ok(resource: Resource, event: Event) -> bool:
    return resource.owner_club_id is not None and resource.owner_club_id != event.club_id


def book(
    db: Session, event: Event, resource: Resource, starts_at: datetime, ends_at: datetime, *, actor_id: int,
    task_id: int | None = None, cause: str | None = None,
) -> Booking:
    if resource.status != "ok":
        raise conflict("out_of_service", f"{resource.name} is out of service.")
    if hit := clashes(db, resource.id, starts_at, ends_at):
        other = db.get(Event, hit[0].event_id)
        raise conflict(
            "double_booking", f"{resource.name} is already booked for {other.name} then.",
            taken_from=hit[0].starts_at.isoformat(), taken_until=hit[0].ends_at.isoformat(),
            alternatives=[{"id": r.id, "name": r.name} for r in alternatives(db, resource, starts_at, ends_at)[:3]],
        )
    ask = needs_owner_ok(resource, event)
    booking = Booking(resource_id=resource.id, event_id=event.id, task_id=task_id, starts_at=starts_at,
                      ends_at=ends_at, requested_by=actor_id, status="requested" if ask else "confirmed")
    db.add(booking)
    db.flush()
    if ask:
        owner = db.get(Club, resource.owner_club_id)
        record(db, "booking", booking, f"Asked {owner.name} for {resource.name}", actor_id=actor_id,
               event_id=event.id, cause=cause)
        tell(db, club_leads(db, owner.id), f"{event.name} wants to borrow {resource.name}", "Please say yes or no.",
             link=f"/clubs/{owner.id}/assets", event_id=event.id, needs_ack=True)
    else:
        record(db, "booking", booking, f"Booked {resource.name}", actor_id=actor_id, event_id=event.id, cause=cause)
    return booking


def decide(db: Session, booking: Booking, approve: bool, *, actor_id: int) -> Booking:
    from . import recovery  # recovery books things, so it imports this module

    db.refresh(booking, with_for_update=True)
    name, event = booking.resource.name, db.get(Event, booking.event_id)
    if approve and clashes(db, booking.resource_id, booking.starts_at, booking.ends_at):
        raise conflict("double_booking", f"{name} was booked by someone else while this request waited.")
    move(db, "booking", booking, "confirmed" if approve else "rejected",
         f"{name} was {'lent' if approve else 'not lent'} to {event.name}", actor_id=actor_id, event_id=event.id)
    db.flush()
    tell(db, [booking.requested_by], f"{'Yes' if approve else 'No'} to borrowing {name}",
         link=f"/events/{event.id}/resources", event_id=event.id)
    recovery.after_booking(db, booking, actor_id=actor_id)
    return booking


def cancel(db: Session, booking: Booking, *, actor_id: int, cause: str | None = None) -> None:
    move(db, "booking", booking, "cancelled", f"Released {booking.resource.name}", actor_id=actor_id,
         event_id=booking.event_id, cause=cause)
    db.flush()


def club_leads(db: Session, club_id: int) -> list[int]:
    return list(db.scalars(select(ClubMembership.user_id).where(
        ClubMembership.club_id == club_id, ClubMembership.status == "active",
        ClubMembership.role.in_(("president", "lead")))))
