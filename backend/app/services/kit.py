"""What a piece of kit is called, what state it's in, and everything that has happened to it."""
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.db import now
from ..models import AssetLog, Booking, Club, Custody, Event, Resource, User
from . import bookings
from .notify import tell

# What each report does to the thing: its condition, and whether it can still be booked.
AFTER = {"damaged": ("damaged", "out_of_service"), "missing": ("missing", "out_of_service"), "repair": ("repair", "out_of_service"), "found": ("good", "ok"), "repaired": ("good", "ok"), "checked": (None, None)}


def tag(r: Resource) -> str:
    """Printed on its sticker. It never changes, even if the thing is renamed."""
    return f"KIT-{r.id:04}"


def check_due(r: Resource) -> bool:
    return bool(r.check_every and (r.checked_at is None or r.checked_at + timedelta(days=r.check_every) < now()))


def note(db: Session, r: Resource, kind: str, text: str = "", *, by: int | None, event_id: int | None = None, cost: int = 0) -> None:
    db.add(AssetLog(resource_id=r.id, kind=kind, note=text.strip(), by_id=by, event_id=event_id, cost=cost))


def promised(db: Session, r: Resource, a: datetime, z: datetime, but_event: int | None) -> Event | None:
    """The other event that has this booked in that time, if there is one."""
    hit = next((b for b in bookings.clashes(db, r.id, a, z) if b.event_id != but_event), None)
    return db.get(Event, hit.event_id) if hit else None


def report(db: Session, r: Resource, kind: str, text: str, *, by: User, cost: int = 0) -> None:
    """Broken, lost, in repair, found, fixed or checked. Events that booked it hear straight away."""
    condition, status = AFTER[kind]
    went = r.status == "ok" and status == "out_of_service"
    if status:
        r.condition, r.status = condition, status
    if kind in ("checked", "repaired"):
        r.checked_at = now()
    note(db, r, kind, text, by=by.id, cost=cost)
    if went:
        from .crew import organisers

        for b in db.scalars(select(Booking).where(Booking.resource_id == r.id, Booking.status == "confirmed", Booking.ends_at > now())):
            e = db.get(Event, b.event_id)
            tell(db, organisers(db, e), f"{r.name} is {'missing' if kind == 'missing' else 'out of use'}", "You have it booked. Pick another one.", link=f"/events/{e.id}/resources", event_id=e.id, needs_ack=True)


def chase(db: Session) -> int:
    """Remind whoever has something on its last day, then the club once a day while it's late."""
    rows = db.scalars(select(Custody).where(Custody.returned_at.is_(None), Custody.due_at < now() + timedelta(hours=12), (Custody.reminded_at.is_(None)) | (Custody.reminded_at < now() - timedelta(hours=20)))
                      .limit(50).with_for_update(skip_locked=True)).all()
    for c in rows:
        r, late = db.get(Resource, c.resource_id), c.due_at < now()
        c.reminded_at = now()
        tell(db, [c.holder_id], f"{r.name} {'should be back by now' if late else 'is due back soon'}", f"Take it to {r.location}." if r.location else "Give it back to a club lead.")
        if late and r.owner_club_id:
            club = db.get(Club, r.owner_club_id)
            tell(db, bookings.club_leads(db, club.id), f"{r.name} is late back", f"{db.get(User, c.holder_id).name} has it.", link=f"/kit/{r.id}")
    return len(rows)
