"""Looking after invited guests: the invitation, their answer, travel, a room, and someone to meet them."""
import secrets
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..core.config import settings
from ..core.db import now
from ..core.errors import conflict, forbidden, invalid, not_found
from ..core.history import audit
from ..core.permissions import get_event, may_run, need_area
from ..core.security import DB, Me
from ..models import Booking, Club, Event, GuestCare, Institution, Resource, Speaker, User
from ..services import pdf
from ..services.crew import organisers
from ..services.notify import tell
from .clubs import get_or_404, names
from .files import download

router = APIRouter(tags=["guests"])
STAGES = ["expected", "picked_up", "here", "left"]


def _care(db, s: Speaker) -> GuestCare:
    return db.get(GuestCare, s.id) or GuestCare(speaker_id=s.id, code="", answer="not_asked", email="", phone="", party=1, food="", needs="", protocol="", stay="", arrives_by="", pickup="", leaves_by="", kit_given=False, stage="expected")


def missing(c: GuestCare) -> list[str]:
    """What still has to be sorted for someone who's coming."""
    if c.answer != "yes" or c.stage == "left":
        return []
    todo = [("Nobody is meeting them", not c.escort_id and c.stage != "left"), ("No arrival time", not c.arrives_at and c.stage in ("expected", "picked_up")), ("No pickup planned", bool(c.arrives_at) and not c.pickup and c.stage == "expected"),
            ("Welcome kit not given", not c.kit_given and c.stage == "here"), ("No way home planned", c.stage == "here" and not c.leaves_at)]
    return [t for t, bad in todo if bad]


def itinerary(s: Speaker, c: GuestCare) -> list[dict]:
    rows = [(c.arrives_at, "Arrives", c.arrives_by), (c.stay_from, "Check in", c.stay), *((i.starts_at, i.title, "On the programme") for i in s.sessions if i.status != "cancelled"), (c.stay_to, "Check out", c.stay), (c.leaves_at, "Leaves", c.leaves_by)]
    return [{"at": t, "what": what, "detail": d} for t, what, d in sorted((r for r in rows if r[0]), key=lambda r: r[0])]


def _full(s: Speaker, c: GuestCare, who: dict) -> dict:
    return {"id": s.id, "name": s.name, "kind": s.kind, "designation": s.designation, "organisation": s.organisation, "photo": s.photo, "answer": c.answer, "invited_at": c.invited_at, "answered_at": c.answered_at, "email": c.email, "phone": c.phone,
            "party": c.party, "food": c.food, "needs": c.needs, "protocol": c.protocol, "stay": c.stay, "stay_from": c.stay_from, "stay_to": c.stay_to, "arrives_at": c.arrives_at, "arrives_by": c.arrives_by, "pickup": c.pickup,
            "leaves_at": c.leaves_at, "leaves_by": c.leaves_by, "kit_given": c.kit_given, "escort": {"id": c.escort_id, "name": who.get(c.escort_id)} if c.escort_id else None, "stage": c.stage, "stage_at": c.stage_at,
            "link": f"/invite/{c.code}" if c.code else "", "missing": missing(c), "itinerary": itinerary(s, c)}


@router.get("/events/{event_id}/hospitality")
def board(event_id: int, user: Me, db: DB):
    """Everything about every guest, for the few people who look after them."""
    e = need_area(db, user, event_id, "guests")
    rows = db.scalars(select(Speaker).where(Speaker.event_id == e.id).order_by(Speaker.id)).all()
    cares = {s.id: _care(db, s) for s in rows}
    who = names(db, [c.escort_id for c in cares.values()])
    rank = {"chief_guest": 0, "speaker": 1, "judge": 2, "performer": 3, "host": 4}
    out = [_full(s, cares[s.id], who) for s in sorted(rows, key=lambda s: (rank.get(s.kind, 9), s.id))]
    count = lambda a: sum(g["answer"] == a for g in out)
    return {"guests": out, "counts": {"yes": count("yes"), "invited": count("invited"), "no": count("no"), "not_asked": count("not_asked"), "here": sum(g["stage"] == "here" for g in out), "party": sum(g["party"] for g in out if g["answer"] == "yes")}}


@router.get("/me/guests")
def my_guests(user: Me, db: DB):
    """For an escort: only what they need to meet their guest, and only until the guest has left."""
    rows = db.execute(select(Speaker, GuestCare, Event).join(GuestCare, GuestCare.speaker_id == Speaker.id).join(Event, Event.id == Speaker.event_id).where(
        GuestCare.escort_id == user.id, GuestCare.stage != "left", Event.status.not_in(("closed", "cancelled"))).order_by(GuestCare.arrives_at.nulls_last())).all()
    return [{"id": s.id, "name": s.name, "designation": s.designation, "organisation": s.organisation, "photo": s.photo, "event": {"id": e.id, "name": e.name}, "phone": c.phone, "party": c.party, "food": c.food, "needs": c.needs, "protocol": c.protocol,
             "pickup": c.pickup, "arrives_by": c.arrives_by, "stay": c.stay, "kit_given": c.kit_given, "stage": c.stage, "itinerary": itinerary(s, c)} for s, c, e in rows]


class CareIn(BaseModel):
    """Only what's sent changes."""
    email: str | None = Field(None, max_length=120, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$|^$")
    phone: str | None = Field(None, max_length=20, pattern=r"^[+\d][\d \-]{6,}$|^$")
    party: int | None = Field(None, ge=1, le=20)
    food: str | None = Field(None, max_length=120)
    needs: str | None = Field(None, max_length=300)
    protocol: str | None = Field(None, max_length=300)
    stay: str | None = Field(None, max_length=120)
    stay_from: datetime | None = None
    stay_to: datetime | None = None
    arrives_at: datetime | None = None
    arrives_by: str | None = Field(None, max_length=120)
    pickup: str | None = Field(None, max_length=160)
    leaves_at: datetime | None = None
    leaves_by: str | None = Field(None, max_length=120)
    kit_given: bool | None = None
    escort_id: int | None = None
    answer: Literal["not_asked", "invited", "yes", "no"] | None = None  # for guests who answer by phone


def _find(db, user: User, speaker_id: int) -> tuple[Speaker, GuestCare, Event]:
    s = get_or_404(db, Speaker, speaker_id, "guest")
    e = need_area(db, user, s.event_id, "guests")
    return s, _row(db, s), e


def _row(db, s: Speaker) -> GuestCare:
    db.scalar(select(Speaker.id).where(Speaker.id == s.id).with_for_update())
    c = db.get(GuestCare, s.id)
    if c is None:
        c = GuestCare(speaker_id=s.id, code=secrets.token_urlsafe(12))
        db.add(c)
        db.flush()
    return c


def _in_order(c: GuestCare) -> None:
    if c.stay_from and c.stay_to and c.stay_to <= c.stay_from:
        raise invalid("They check out before they check in. Look at the room's dates.")
    if c.arrives_at and c.leaves_at and c.leaves_at <= c.arrives_at:
        raise invalid("They leave before they arrive. Look at the times.")


@router.patch("/guests/{speaker_id}")
def look_after(speaker_id: int, body: CareIn, user: Me, db: DB):
    s, c, e = _find(db, user, speaker_id)
    new = body.model_dump(exclude_unset=True)
    can_be_empty = {"stay_from", "stay_to", "arrives_at", "leaves_at", "escort_id"}
    was = c.escort_id
    if new.get("escort_id"):
        get_or_404(db, User, new["escort_id"], "person", institution_id=user.institution_id)
    for k, v in new.items():
        if v is not None or k in can_be_empty:
            setattr(c, k, v.strip() if isinstance(v, str) else v)
    if new.get("answer") in ("yes", "no"):
        c.answered_at = now()
    _in_order(c)
    if c.escort_id and c.escort_id != was:
        tell(db, [c.escort_id], f"You're meeting {s.name} at {e.name}", "Their times and phone number are on your shifts page.", link="/me/guests", event_id=e.id, needs_ack=True)
        audit(db, "guest_escort", "speaker", s.id, s.name, actor_id=user.id, event_id=e.id)
    db.commit()
    return {"ok": True}


@router.post("/guests/{speaker_id}/invited")
def invited(speaker_id: int, user: Me, db: DB):
    """Makes the guest's own page. The organiser sends the link themselves; Cleo doesn't write to guests."""
    s, c, e = _find(db, user, speaker_id)
    if e.status in ("closed", "cancelled"):
        raise conflict("over", "This event is over.")
    if c.answer == "not_asked":
        c.answer, c.invited_at = "invited", now()
        audit(db, "guest_invited", "speaker", s.id, s.name, actor_id=user.id, event_id=e.id)
    db.commit()
    return {"link": f"/invite/{c.code}"}


class Stage(BaseModel):
    stage: Literal["expected", "picked_up", "here", "left"]


@router.post("/guests/{speaker_id}/stage")
def move_stage(speaker_id: int, body: Stage, user: Me, db: DB):
    """One tap for the escort: picked up, here, gone home."""
    s = get_or_404(db, Speaker, speaker_id, "guest")
    e, c = get_event(db, user, s.event_id), db.get(GuestCare, s.id)
    boss = may_run(db, user, e, "guests")
    if c is None and not boss or c and c.escort_id != user.id and not boss:
        raise not_found("guest")
    c = c or _row(db, s)
    db.refresh(c, with_for_update=True)
    if c.stage == body.stage:
        return {"ok": True}  # pressed twice
    if not boss and STAGES.index(body.stage) < STAGES.index(c.stage):
        raise forbidden("Only the organisers can move them back.")
    if c.answer == "no":
        raise conflict("not_coming", "They said they can't come.")
    c.stage, c.stage_at = body.stage, now()
    said = {"picked_up": "has been picked up", "here": "is here", "left": "has left", "expected": "is on the way"}[body.stage]
    tell(db, set(organisers(db, e)) - {user.id}, f"{s.name} {said}", f"{user.name} is with them." if body.stage in ("picked_up", "here") else "", link=f"/events/{e.id}/hospitality", event_id=e.id)
    db.commit()
    return {"ok": True}


@router.post("/guests/{speaker_id}/kit")
def give_kit(speaker_id: int, user: Me, db: DB):
    s = get_or_404(db, Speaker, speaker_id, "guest")
    e, c = get_event(db, user, s.event_id), db.get(GuestCare, s.id)
    if c is None or (c.escort_id != user.id and not may_run(db, user, e, "guests")):
        raise not_found("guest")
    c.kit_given = True
    db.commit()
    return {"ok": True}


# ---- the guest's own page

def _open(db, code: str) -> tuple[Speaker, GuestCare, Event]:
    c = db.scalar(select(GuestCare).where(GuestCare.code == code, GuestCare.answer != "not_asked"))
    s = db.get(Speaker, c.speaker_id) if c else None
    e = db.get(Event, s.event_id) if s else None
    if e is None or e.status == "cancelled":
        raise not_found("invitation")
    return s, c, e


@router.get("/invites/{code}")
def invitation(code: str, response: Response, db: DB):
    """Whoever holds the link is the guest. It shows their plans, and nothing the team wrote about them."""
    response.headers["Cache-Control"] = "no-store"
    s, c, e = _open(db, code)
    rooms = db.scalars(select(Resource.name).join(Booking).where(Booking.event_id == e.id, Booking.status == "confirmed", Resource.kind == "venue").distinct().order_by(Resource.name)).all()
    escort = db.get(User, c.escort_id) if c.escort_id and c.answer == "yes" else None
    return {"name": s.name, "kind": s.kind, "part": s.part, "answer": c.answer, "party": c.party, "food": c.food, "needs": c.needs, "arrives_at": c.arrives_at, "arrives_by": c.arrives_by, "pickup": c.pickup, "stay": c.stay,
            "itinerary": itinerary(s, c), "escort": escort.name if escort else None, "over": e.status in ("wrap_up", "closed") or e.ends_at < now(),
            "event": {"name": e.name, "slug": e.slug, "summary": e.summary, "starts_at": e.starts_at, "ends_at": e.ends_at, "poster": e.poster, "club": db.get(Club, e.club_id).name, "venues": rooms}}


class Reply(BaseModel):
    coming: bool
    party: int = Field(1, ge=1, le=20)
    food: str = Field("", max_length=120)
    needs: str = Field("", max_length=300)
    arrives_at: datetime | None = None
    arrives_by: str = Field("", max_length=120)


@router.post("/invites/{code}")
def reply(code: str, body: Reply, db: DB):
    s, c, e = _open(db, code)
    db.refresh(c, with_for_update=True)
    if e.status in ("wrap_up", "closed") or e.ends_at < now():
        raise conflict("over", "This event is over.")
    changed = c.answer != ("yes" if body.coming else "no")
    c.answer, c.answered_at = "yes" if body.coming else "no", now()
    if body.coming:
        c.party, c.food, c.needs, c.arrives_by = body.party, body.food.strip(), body.needs.strip(), body.arrives_by.strip()
        c.arrives_at = body.arrives_at or c.arrives_at
        _in_order(c)
    if changed:
        tell(db, organisers(db, e), f"{s.name} {'is coming' if body.coming else 'can’t come'}", "" if body.coming else "Look at the programme: their part needs someone else." if s.sessions else "", link=f"/events/{e.id}/hospitality", event_id=e.id, needs_ack=not body.coming)
    db.commit()
    return {"ok": True}


@download("invitation")
def invitation_pdf(db, user: User, item: int):
    s = get_or_404(db, Speaker, item, "guest")
    e = need_area(db, user, s.event_id, "guests")

    def make() -> bytes:
        c, club, inst = _care(db, s), db.get(Club, e.club_id), db.get(Institution, e.institution_id)
        role = {"chief_guest": "as our chief guest", "speaker": "to speak", "judge": "to judge", "performer": "to perform", "host": "to host"}.get(s.kind, "")
        body = f"Dear {s.name},\n\n{club.name} is holding {e.name} on {pdf.day(e.starts_at)}, starting at {pdf.clock(e.starts_at)}. We would be honoured if you joined us {role}.\n\n"
        body += f"{s.part}.\n\n".replace("..", ".") if s.part else ""
        body += "".join(f"{x.title}: {pdf.day(x.starts_at)}, {pdf.clock(x.starts_at)}\n" for x in s.sessions if x.status != "cancelled")
        body += "\nWe will look after your travel on campus, your meals and anything else you need." + (f"\n\nPlease let us know here: {settings.web_origin}/invite/{c.code}" if c.code and c.answer != "not_asked" else "")
        return pdf.letter(inst, ref=f"INV/{pdf.local(e.starts_at).year}/{s.id:04}", on=c.invited_at or now(), to=", ".join(x for x in (s.name, s.designation, s.organisation) if x), subject=f"Invitation to {e.name}", body=body, club=club.name,
                          signed=[(user.name, f"For {club.name}")], noc=False, state="Invitation", outside=True)
    return f"Invitation, {s.name}.pdf", "application/pdf", make


@download("guest-plan")
def day_sheet(db, user: User, item: int):
    """Every guest's times on paper, for the hospitality desk."""
    e = need_area(db, user, item, "guests")

    def make() -> bytes:
        story: list = [pdf.p("Guest plan", pdf.H1), pdf.p(f"{e.name}, {pdf.day(e.starts_at)}. Private: keep this sheet with the hospitality team."), pdf.Spacer(1, 6)]
        for s in db.scalars(select(Speaker).where(Speaker.event_id == e.id).order_by(Speaker.id)):
            c = _care(db, s)
            if c.answer != "yes":
                continue
            escort = db.get(User, c.escort_id) if c.escort_id else None
            story += [pdf.p(s.name, pdf.H2), pdf.facts([("From", ", ".join(x for x in (s.designation, s.organisation) if x)), ("Phone", c.phone), ("People", str(c.party)), ("Met by", f"{escort.name}, {escort.phone}".rstrip(", ") if escort else "Nobody yet"), ("Pickup", c.pickup), ("Food", c.food), ("Needs", c.needs), ("Protocol", c.protocol)])]
            if rows := itinerary(s, c):
                story.append(pdf.table(["When", "What", ""], [[f"{pdf.day(r['at'])}, {pdf.clock(r['at'])}", r["what"], r["detail"]] for r in rows], [4, 4, 4]))
        return pdf.page(db.get(Institution, e.institution_id), f"Guest plan, {e.name}", story, club=db.get(Club, e.club_id).name, foot=f"{e.name}. Private.")
    return f"{e.name} guest plan.pdf", "application/pdf", make
