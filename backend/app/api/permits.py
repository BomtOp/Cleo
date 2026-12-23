"""One board for every yes an event needs: campus approvals, borrowed rooms and kit, and anything else the team has to ask for."""
from datetime import datetime, timedelta

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..core.db import now
from ..core.errors import conflict, forbidden, invalid, not_found
from ..core.history import audit
from ..core.permissions import INSIDE, MANAGE, event_role, get_event
from ..core.security import DB, Me
from ..models import Approval, Booking, Club, Event, Permission, Resource, User
from ..services.crew import organisers
from ..services.notify import tell
from .clubs import get_or_404, names

router = APIRouter(tags=["permissions"])
ROLES = {"faculty": "Faculty coordinator", "admin": "Campus office"}
PILE = {"approved": "granted", "confirmed": "granted", "rejected": "denied", "pending": "waiting", "requested": "waiting"}


def may_decide(db, user: User, e: Event, p: Permission) -> bool:
    if p.status != "waiting":
        return False
    if p.decider_id:
        return user.id == p.decider_id
    return event_role(db, user, e) in MANAGE  # writing down what someone outside Cleo said


def permission_out(db, user: User, e: Event, p: Permission, who: dict) -> dict:
    return {"id": p.id, "from": "team", "status": p.status, "title": p.title, "detail": p.detail, "holder": p.holder, "decider": p.decider,
            "outside": p.decider_id is None, "reason": p.reason, "at": p.decided_at or p.asked_at, "needed_by": p.needed_by, "asked_by": who.get(p.asked_by),
            "written_by": who.get(p.decided_by) if p.decided_by and p.decided_by != p.decider_id else None, "link": None,
            "can_decide": may_decide(db, user, e, p), "can_edit": p.asked_by == user.id or event_role(db, user, e) in MANAGE}


def _row(status, title, holder, decider, reason, at, link) -> dict:
    return {"id": None, "from": "cleo", "status": PILE[status], "title": title, "detail": "", "holder": holder, "decider": decider, "outside": False,
            "reason": reason, "at": at, "needed_by": None, "asked_by": None, "written_by": None, "link": link, "can_decide": False, "can_edit": False}


@router.get("/events/{event_id}/permissions")
def board(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *INSIDE)
    club = db.get(Club, e.club_id).name
    steps = db.scalars(select(Approval).where(Approval.event_id == e.id).order_by(Approval.round.desc(), Approval.step)).all()
    who = names(db, [a.decided_by for a in steps])
    rows = [_row(a.status, "The event itself", club, who.get(a.decided_by) or ROLES.get(a.approver_role, a.approver_role), a.reason, a.decided_at or e.created_at,
                 f"/events/{e.id}/team") for a in steps if a.status in PILE and a.round == steps[0].round]
    borrowed = db.execute(select(Booking, Resource).join(Resource).where(
        Booking.event_id == e.id, Booking.status.in_(("requested", "confirmed", "rejected"))).order_by(Booking.id)).all()
    for b, r in borrowed:
        owner = db.get(Club, r.owner_club_id).name if r.owner_club_id else ROLES["admin"]
        if r.owner_club_id != e.club_id:  # our own things need nobody's yes
            rows.append(_row(b.status, r.name, club, owner, "", b.created_at, f"/events/{e.id}/resources"))
    asked = db.scalars(select(Permission).where(Permission.event_id == e.id).order_by(Permission.needed_by.nulls_last(), Permission.id)).all()
    who = names(db, [p.asked_by for p in asked] + [p.decided_by for p in asked])
    rows = [permission_out(db, user, e, p, who) for p in asked] + rows
    return {"can_manage": event_role(db, user, e) in MANAGE, "rows": rows}


class Ask(BaseModel):
    title: str = Field(min_length=3, max_length=100)
    detail: str = Field("", max_length=500)
    holder: str = Field(min_length=2, max_length=80)
    decider_id: int | None = None
    decider: str = Field("", max_length=80)  # for someone who isn't on Cleo
    needed_by: datetime | None = None


@router.post("/events/{event_id}/permissions", status_code=201)
def ask(event_id: int, body: Ask, user: Me, db: DB):
    e = get_event(db, user, event_id, *INSIDE)
    if e.status in ("closed", "cancelled"):
        raise conflict("over", "This event is over.")
    person = get_or_404(db, User, body.decider_id, "person", institution_id=user.institution_id) if body.decider_id else None
    if person and person.id == user.id:
        raise invalid("You can't give yourself permission. Pick someone else.")
    if not person and len(body.decider.strip()) < 2:
        raise invalid("Say who decides this.")
    p = Permission(event_id=e.id, asked_by=user.id, **body.model_dump() | {"decider": person.name if person else body.decider.strip()})
    db.add(p)
    db.flush()
    _ask_them(db, e, p)
    db.commit()
    return {"id": p.id}


def _ask_them(db, e: Event, p: Permission) -> None:
    if p.decider_id:
        tell(db, [p.decider_id], f"{e.name} needs your yes: {p.title}", p.detail or f"For {p.holder}.", link="/approvals", event_id=e.id, needs_ack=True)


def _find(db, user: User, permission_id: int) -> tuple[Permission, Event]:
    p = db.get(Permission, permission_id)
    if p is None:
        raise not_found("request")
    e = get_event(db, user, p.event_id)
    if user.id != p.decider_id and event_role(db, user, e) not in INSIDE:
        raise not_found("request")
    db.refresh(p, with_for_update=True)
    return p, e


class Decide(BaseModel):
    yes: bool
    reason: str = Field("", max_length=300)


@router.post("/permissions/{permission_id}/decide")
def decide(permission_id: int, body: Decide, user: Me, db: DB):
    p, e = _find(db, user, permission_id)
    if p.status != "waiting":
        raise conflict("already_decided", "This was already decided.")
    if not may_decide(db, user, e, p):
        raise forbidden(f"This one is for {p.decider}.")
    if not body.yes and not body.reason.strip():
        raise invalid("Say why, so they know what to change.")
    p.status, p.reason, p.decided_by, p.decided_at = "granted" if body.yes else "denied", body.reason.strip(), user.id, now()
    said = f"{p.decider} said {'yes' if body.yes else 'no'}"
    audit(db, f"permission_{p.status}", "permission", p.id, f"{p.title}: {said}" + ("" if p.decider_id else f", written down by {user.name}"), actor_id=user.id, event_id=e.id)
    tell(db, ({p.asked_by} | organisers(db, e)) - {user.id}, f"{said}: {p.title}", p.reason, link=f"/events/{e.id}/permissions", event_id=e.id)
    db.commit()
    return {"ok": True}


@router.post("/permissions/{permission_id}/nudge")
def nudge(permission_id: int, user: Me, db: DB):
    p, e = _find(db, user, permission_id)
    if p.status != "waiting" or not p.decider_id:
        raise conflict("nobody_to_nudge", "There's nobody on Cleo to remind about this.")
    if p.nudged_at and p.nudged_at > now() - timedelta(hours=1):
        raise conflict("just_nudged", f"{p.decider} was reminded less than an hour ago.")
    p.nudged_at = now()
    _ask_them(db, e, p)
    db.commit()
    return {"ok": True}


class Again(BaseModel):
    detail: str = Field(min_length=3, max_length=500)


@router.post("/permissions/{permission_id}/again")
def ask_again(permission_id: int, body: Again, user: Me, db: DB):
    """After a no: say what changed and ask once more. The first answer stays in the record."""
    p, e = _find(db, user, permission_id)
    if p.asked_by != user.id and event_role(db, user, e) not in MANAGE:
        raise forbidden("Only the person who asked, or an organiser, can ask again.")
    if p.status != "denied":
        raise conflict("not_denied", "This one hasn't been turned down.")
    p.status, p.detail, p.reason, p.decided_by, p.decided_at, p.asked_at = "waiting", body.detail.strip(), "", None, None, now()
    _ask_them(db, e, p)
    db.commit()
    return {"ok": True}


@router.delete("/permissions/{permission_id}")
def withdraw(permission_id: int, user: Me, db: DB):
    p, e = _find(db, user, permission_id)
    if p.asked_by != user.id and event_role(db, user, e) not in MANAGE:
        raise forbidden("Only the person who asked, or an organiser, can take this back.")
    if p.status != "waiting":
        raise conflict("already_decided", "It's been decided, so it stays on the record.")
    db.delete(p)
    db.commit()
    return {"ok": True}


@router.get("/me/permissions")
def waiting_for_me(user: Me, db: DB):
    """Requests this person has to answer, for any event, even one they aren't working on."""
    rows = db.execute(select(Permission, Event).join(Event, Event.id == Permission.event_id).where(
        Permission.decider_id == user.id, Permission.status == "waiting", Event.status.not_in(("closed", "cancelled")))
        .order_by(Permission.needed_by.nulls_last(), Permission.id)).all()
    who = names(db, [p.asked_by for p, _ in rows])
    return [{"id": p.id, "title": p.title, "detail": p.detail, "holder": p.holder, "needed_by": p.needed_by, "asked_by": who.get(p.asked_by),
             "event": {"id": e.id, "name": e.name, "starts_at": e.starts_at}} for p, e in rows]
