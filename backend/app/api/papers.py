"""Official letters: what an event has to ask for, the letter itself, and how far each one has got."""
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from ..core.db import now
from ..core.errors import conflict, forbidden, invalid, not_found
from ..core.history import audit
from ..core.idempotency import Key, once
from ..core.permissions import INSIDE, MANAGE, event_role, get_event
from ..core.security import DB, Me
from ..models import Booking, Club, Document, Event, Institution, Paper, PaperStep, Permission, Resource, Speaker, User
from ..services import pdf
from ..services.crew import organisers
from ..services.files import files_of, keep
from ..services.notify import tell
from .clubs import get_or_404, names
from .files import OWNERS, download

router = APIRouter(tags=["papers"])
Authority = Literal["principal", "director", "hod", "administration", "security", "transport", "facilities", "other"]
WHO = {"principal": "The Principal", "director": "The Director", "hod": "The Head of Department", "administration": "The Administrative Officer", "security": "The Chief Security Officer",
       "transport": "The Transport Officer", "facilities": "The Facilities Manager", "other": "Whom it may concern"}
# Where a letter can go from each place, and who moves it there.
SEND = {"draft", "revision", "rejected"}
DECIDE = {"submitted": {"under_review", "approved", "rejected", "revision"}, "under_review": {"approved", "rejected", "revision"}}
WORDS = {"submitted": "was sent to", "under_review": "is being read by", "approved": "was approved by", "rejected": "was turned down by", "revision": "needs changes, says"}


def template(db, e: Event, kind: str, authority: str) -> dict:
    """A first draft from what Cleo already knows about the event."""
    club = db.get(Club, e.club_id).name
    rooms = db.scalars(select(Resource.name).join(Booking).where(Booking.event_id == e.id, Booking.status == "confirmed", Resource.kind == "venue").distinct()).all()
    where = " and ".join(rooms) if rooms else "a venue to be confirmed"
    when = f"{pdf.day(e.starts_at)}, from {pdf.clock(e.starts_at)} to {pdf.clock(e.ends_at)}" + ("" if pdf.day(e.starts_at) == pdf.day(e.ends_at) else f" on {pdf.day(e.ends_at)}")
    guests = db.scalar(select(func.count()).select_from(Speaker).where(Speaker.event_id == e.id)) or 0
    ask = {
        "principal": "We request your permission to hold this event on campus.", "director": "We request your permission to hold this event on campus.",
        "hod": "We request your permission to hold this event, and for the student organisers to be excused from classes that fall during it.",
        "administration": "We request administrative approval for this event and the arrangements it needs.",
        "security": f"We request security staff at the entrances, and permission for up to {e.capacity} people to be on the premises during these hours.",
        "transport": "We request vehicles for our guests and equipment. We will send the pickup times and places separately.",
        "facilities": f"We request the use of {where}, with electricity, cleaning and housekeeping support before and after the event.",
        "other": "We request your permission for the arrangements this event needs."}[authority]
    if kind == "noc":
        ask = "We request a No Objection Certificate for this event, so that we can go ahead with the arrangements."
    title = {"principal": "Permission to hold", "director": "Permission to hold", "hod": "Permission for students to organise", "administration": "Administrative approval for", "security": "Security arrangements for",
             "transport": "Transport for", "facilities": "Use of campus facilities for", "other": "Permission for"}[authority]
    lines = ["Respected Sir or Madam,", f"{club} is organising {e.name} on {when}, at {where}." + (f" {e.summary}" if e.summary else ""),
             f"We expect up to {e.capacity} people" + (f", including {guests} invited guest{'s' if guests != 1 else ''}." if guests else "."), ask,
             "We will follow all college rules, look after the venue and hand it back in the condition we found it.", "Thank you for your time."]
    return {"kind": kind, "authority": authority, "addressed_to": WHO[authority], "title": f"{'No objection certificate for' if kind == 'noc' else title} {e.name}", "body": "\n\n".join(lines)}


def suggested(db, e: Event) -> list[dict]:
    """Letters an event like this usually needs. The college's own rules decide; this only saves forgetting one."""
    inst = db.get(Institution, e.institution_id)
    written = set(db.execute(select(Paper.kind, Paper.authority).where(Paper.event_id == e.id)).all())
    ends, start = pdf.local(e.ends_at), pdf.local(e.starts_at)
    guests = db.scalar(select(func.count()).select_from(Speaker).where(Speaker.event_id == e.id)) or 0
    campus_room = db.scalar(select(Resource.name).join(Booking).where(Booking.event_id == e.id, Booking.status == "confirmed", Resource.kind == "venue", Resource.owner_club_id.is_(None)).limit(1))
    late = ends.hour >= 21 or ends.hour < 5 or ends.date() > start.date()
    rules = [("letter", "hod", "Students will miss or move classes for it"),
             ("letter", "principal", f"More than {inst.admin_approval_over} people") if e.capacity > inst.admin_approval_over else None,
             ("letter", "facilities", f"It uses {campus_room}") if campus_room else None,
             ("letter", "security", "It runs late" if late else f"Up to {e.capacity} people") if late or e.capacity >= 150 else None,
             ("noc", "administration", "Guests are coming from outside") if guests else None]
    return [{"kind": r[0], "authority": r[1], "why": r[2]} for r in rules if r and (r[0], r[1]) not in written]


def may_decide(db, user: User, e: Event, p: Paper) -> bool:
    if p.status not in DECIDE:
        return False
    return user.id == p.decider_id if p.decider_id else event_role(db, user, e) in MANAGE


def paper_out(db, user: User, e: Event, p: Paper, who: dict, files: dict) -> dict:
    due = p.needed_by and p.status != "approved"
    return {"id": p.id, "kind": p.kind, "authority": p.authority, "addressed_to": p.addressed_to, "title": p.title, "status": p.status, "version": p.version, "needed_by": p.needed_by,
            "late": bool(due and p.needed_by < now()), "remarks": p.remarks, "submitted_at": p.submitted_at, "decided_at": p.decided_at, "owner": {"id": p.owner_id, "name": who.get(p.owner_id)} if p.owner_id else None,
            "decider": {"id": p.decider_id, "name": who.get(p.decider_id)} if p.decider_id else None, "can_edit": event_role(db, user, e) in MANAGE and p.status in SEND,
            "can_decide": may_decide(db, user, e, p), "files": files.get(p.id, [])}


@router.get("/events/{event_id}/papers")
def papers(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *INSIDE)
    rows = db.scalars(select(Paper).where(Paper.event_id == e.id).order_by(Paper.needed_by.nulls_last(), Paper.id)).all()
    who, files = names(db, [i for p in rows for i in (p.owner_id, p.decider_id)]), files_of(db, "paper", [p.id for p in rows])
    if event_role(db, user, e) == "crew":
        files = {}  # crew see where things stand, not the documents
    counts = {s: sum(p.status == s for p in rows) for s in ("draft", "submitted", "under_review", "approved", "rejected", "revision")}
    manage = event_role(db, user, e) in MANAGE
    return {"papers": [paper_out(db, user, e, p, who, files) for p in rows], "counts": counts, "can_manage": manage and e.status not in ("closed", "cancelled"),
            "suggested": suggested(db, e) if manage and e.status not in ("closed", "cancelled") else []}


@router.get("/events/{event_id}/papers/draft")
def draft(event_id: int, kind: Literal["letter", "noc"], authority: Authority, user: Me, db: DB):
    return template(db, get_event(db, user, event_id, *MANAGE), kind, authority)


class PaperIn(BaseModel):
    kind: Literal["letter", "noc"]
    authority: Authority
    addressed_to: str = Field(min_length=2, max_length=120)
    title: str = Field(min_length=3, max_length=160)
    body: str = Field(min_length=10, max_length=6000)
    needed_by: datetime | None = None
    owner_id: int | None = None
    decider_id: int | None = None


def _check_people(db, user: User, e: Event, body: PaperIn) -> None:
    if body.owner_id and body.owner_id not in organisers(db, e):
        raise invalid("The person responsible has to be one of this event's organisers.")
    if body.decider_id:
        get_or_404(db, User, body.decider_id, "person", institution_id=user.institution_id)
        if body.decider_id in organisers(db, e) | {user.id}:
            raise invalid("Someone running the event can't approve its letters. Pick someone else.")


def _step(db, p: Paper, user_id: int | None) -> None:
    db.add(PaperStep(paper_id=p.id, status=p.status, version=p.version, title=p.title, body=p.body, remarks=p.remarks, by_id=user_id))


@router.post("/events/{event_id}/papers", status_code=201)
def write(event_id: int, body: PaperIn, user: Me, db: DB, key: Key = None):
    e = get_event(db, user, event_id, *MANAGE)
    if e.status in ("closed", "cancelled"):
        raise conflict("over", "This event is over.")
    _check_people(db, user, e, body)

    def work():
        p = Paper(event_id=e.id, **body.model_dump() | {"owner_id": body.owner_id or user.id})
        db.add(p)
        db.flush()
        _step(db, p, user.id)
        return {"id": p.id}

    return once(db, user, key, work)


@router.post("/events/{event_id}/papers/suggested", status_code=201)
def write_suggested(event_id: int, user: Me, db: DB, key: Key = None):
    """Drafts every letter on the suggested list, each due five days before the event if there's time."""
    e = get_event(db, user, event_id, *MANAGE)

    def work():
        db.execute(select(Event.id).where(Event.id == e.id).with_for_update())  # two taps can't write them twice
        due = e.starts_at - timedelta(days=5)
        made = 0
        for s in suggested(db, e):
            p = Paper(event_id=e.id, owner_id=user.id, needed_by=due if due > now() else (e.starts_at if e.starts_at > now() else None), **template(db, e, s["kind"], s["authority"]))
            db.add(p)
            db.flush()
            _step(db, p, user.id)
            made += 1
        return {"made": made}

    return once(db, user, key, work)


def find(db, user: User, paper_id: int, lock: bool = False) -> tuple[Paper, Event]:
    p = db.get(Paper, paper_id)
    if p is None:
        raise not_found("letter")
    e = get_event(db, user, p.event_id)
    asked = user.id == p.decider_id and p.status != "draft"
    if not asked and event_role(db, user, e) not in (*MANAGE, "faculty"):
        raise not_found("letter")
    if lock:
        db.refresh(p, with_for_update=True)
    return p, e


@router.get("/papers/{paper_id}")
def one(paper_id: int, user: Me, db: DB):
    p, e = find(db, user, paper_id)
    who = names(db, [p.owner_id, p.decider_id, *(s.by_id for s in p.steps)])
    return paper_out(db, user, e, p, who, files_of(db, "paper", [p.id])) | {
        "body": p.body, "event": {"id": e.id, "name": e.name}, "can_attach": user.id == p.decider_id or event_role(db, user, e) in MANAGE,
        "steps": [{"id": s.id, "status": s.status, "version": s.version, "remarks": s.remarks, "by": who.get(s.by_id), "at": s.at, "title": s.title, "body": s.body} for s in p.steps]}


@router.put("/papers/{paper_id}")
def edit(paper_id: int, body: PaperIn, user: Me, db: DB):
    p, e = find(db, user, paper_id, lock=True)
    if event_role(db, user, e) not in MANAGE:
        raise forbidden("Only this event's organisers can do that.")
    if p.status not in SEND:
        raise conflict("sent", "This letter has been sent, so its words are fixed. They can send it back for changes.")
    _check_people(db, user, e, body)
    for k, v in body.model_dump().items():
        setattr(p, k, v)
    p.owner_id = body.owner_id or user.id
    db.commit()
    return {"ok": True}


@router.post("/papers/{paper_id}/send")
def send(paper_id: int, user: Me, db: DB):
    p, e = find(db, user, paper_id, lock=True)
    if event_role(db, user, e) not in MANAGE:
        raise forbidden("Only this event's organisers can do that.")
    if p.status not in SEND:
        raise conflict("sent", "This letter is already with them.")
    if p.status != "draft":
        p.version += 1
    p.status, p.submitted_at, p.decided_at, p.remarks, p.reminded_at = "submitted", now(), None, "", None
    _step(db, p, user.id)
    if p.decider_id:
        tell(db, [p.decider_id], f"{e.name} has a letter for you", p.title, link=f"/papers/{p.id}", event_id=e.id, needs_ack=True)
    db.commit()
    return {"ok": True}


class Verdict(BaseModel):
    to: Literal["under_review", "approved", "rejected", "revision"]
    remarks: str = Field("", max_length=1000)


@router.post("/papers/{paper_id}/decide")
def decide(paper_id: int, body: Verdict, user: Me, db: DB):
    p, e = find(db, user, paper_id, lock=True)
    if body.to not in DECIDE.get(p.status, ()):
        raise conflict("already_decided", "This letter has already moved on. Have another look.")
    if not may_decide(db, user, e, p):
        raise forbidden(f"This one is for {names(db, [p.decider_id]).get(p.decider_id, 'someone else')} to answer.")
    if body.to in ("rejected", "revision") and not body.remarks.strip():
        raise invalid("Say why, so they know what to change.")
    p.status, p.remarks = body.to, body.remarks.strip()
    p.decided_at = None if body.to == "under_review" else now()
    _step(db, p, user.id)
    said = f"“{p.title}” {WORDS[body.to]} {p.addressed_to[0].lower() + p.addressed_to[1:] if p.addressed_to.startswith('The ') else p.addressed_to}"
    audit(db, f"paper_{body.to}", "paper", p.id, said + ("" if p.decider_id else f", written down by {user.name}"), actor_id=user.id, event_id=e.id)
    tell(db, ({p.owner_id} | organisers(db, e)) - {user.id}, said, p.remarks, link=f"/papers/{p.id}", event_id=e.id)
    db.commit()
    return {"ok": True}


class Attach(BaseModel):
    data: str
    name: str = Field(max_length=200)
    kind: Literal["signed", "support"] = "support"


@router.post("/papers/{paper_id}/files", status_code=201)
def attach(paper_id: int, body: Attach, user: Me, db: DB, key: Key = None):
    p, e = find(db, user, paper_id)
    if user.id != p.decider_id and event_role(db, user, e) not in MANAGE:
        raise forbidden("Only this event's organisers can do that.")
    return once(db, user, key, lambda: {"id": keep(db, e.id, "paper", p.id, body.kind, body.name, body.data, user.id).id})


@router.delete("/documents/{document_id}")
def drop_file(document_id: int, user: Me, db: DB):
    d = get_or_404(db, Document, document_id, "file")
    e = get_event(db, user, d.event_id)
    if d.uploaded_by != user.id and event_role(db, user, e) not in MANAGE:
        raise not_found("file")
    if d.owner_type == "paper" and db.get(Paper, d.owner_id).status == "approved" and d.kind == "signed":
        raise conflict("on_record", "This is the signed copy of an approved letter, so it stays.")
    if d.owner_type == "expense":
        raise conflict("on_record", "Bills stay with their claim.")
    audit(db, "file_deleted", "document", d.id, d.name, actor_id=user.id, event_id=e.id)
    db.delete(d)
    db.commit()
    return {"ok": True}


@router.delete("/papers/{paper_id}")
def throw_away(paper_id: int, user: Me, db: DB):
    p, e = find(db, user, paper_id, lock=True)
    if event_role(db, user, e) not in MANAGE:
        raise forbidden("Only this event's organisers can do that.")
    if p.submitted_at:
        raise conflict("on_record", "It was sent, so it stays on the record.")
    for d in db.scalars(select(Document).where(Document.owner_type == "paper", Document.owner_id == p.id)):
        db.delete(d)
    db.delete(p)
    db.commit()
    return {"ok": True}


@router.get("/me/papers")
def for_me(user: Me, db: DB):
    """Letters waiting for this person's answer."""
    rows = db.execute(select(Paper, Event.name).join(Event, Event.id == Paper.event_id).where(Paper.decider_id == user.id, Paper.status.in_(DECIDE))
                      .order_by(Paper.needed_by.nulls_last(), Paper.id)).all()
    return [{"id": p.id, "title": p.title, "status": p.status, "needed_by": p.needed_by, "event": event} for p, event in rows]


@download("letter")
def letter_pdf(db, user: User, item: int):
    p, e = find(db, user, item)
    club, inst = db.get(Club, e.club_id).name, db.get(Institution, e.institution_id)
    owner = db.get(User, p.owner_id) if p.owner_id else None
    signed = [(owner.name if owner else club, f"For {club}"), ("", "Faculty coordinator")]
    ref = f"{''.join(w[0] for w in club.split()).upper()}/{pdf.local(p.created_at).year}/{p.id:04}"
    state = {"draft": "Draft, not sent yet", "submitted": "Sent", "under_review": "Being read", "approved": "Approved", "rejected": "Turned down", "revision": "Being changed"}[p.status]
    return f"{p.title}.pdf", "application/pdf", lambda: pdf.letter(
        inst, ref=ref, on=p.submitted_at or now(), to=p.addressed_to, subject=p.title, body=p.body, club=club, signed=signed, noc=p.kind == "noc", state=f"{state}. Version {p.version}")


@download("passport")
def passport_pdf(db, user: User, item: int):
    """The Event Permission Passport: every permission an event asked for, on one page to carry on the day."""
    e = get_event(db, user, item, *INSIDE)
    club, inst = db.get(Club, e.club_id).name, db.get(Institution, e.institution_id)

    def make() -> bytes:
        said = {"approved": "Approved", "granted": "Approved", "rejected": "Turned down", "denied": "Turned down", "revision": "Needs changes", "draft": "Not sent"}
        rows = [[p.title, p.addressed_to, said.get(p.status, "Waiting"), pdf.day(p.decided_at) if p.decided_at else ""] for p in db.scalars(select(Paper).where(Paper.event_id == e.id).order_by(Paper.id))]
        rows += [[p.title, p.decider, said.get(p.status, "Waiting"), pdf.day(p.decided_at) if p.decided_at else ""] for p in db.scalars(select(Permission).where(Permission.event_id == e.id).order_by(Permission.id))]
        yes = sum(r[2] == "Approved" for r in rows)
        story = [pdf.p("Permission passport", pdf.H1), pdf.p(f"{e.name}, {pdf.day(e.starts_at)}", pdf.H2), pdf.p(f"{yes} of {len(rows)} permissions approved. Printed {pdf.day(now())}, {pdf.clock(now())}."), pdf.Spacer(1, 8)]
        story += [pdf.table(["Permission", "From", "Answer", "On"], rows, [5, 3.5, 2, 2.4])] if rows else [pdf.p("Nothing has been asked for yet.")]
        return pdf.page(inst, f"Permission passport, {e.name}", story, club=club, foot=f"{e.name}. Check Cleo for the latest answers.")
    return f"{e.name} permission passport.pdf", "application/pdf", make


OWNERS["paper"] = lambda db, user, item: find(db, user, item)


# ---- the college's letterhead

class Letterhead(BaseModel):
    address: str = Field("", max_length=110)
    contact: str = Field("", max_length=110)
    logo: str | None = None  # a picture as base64; empty takes it off


@router.get("/campus/letterhead")
def letterhead(user: Me, db: DB):
    i = db.get(Institution, user.institution_id)
    return {"name": i.name, "address": i.address, "contact": i.contact, "has_logo": i.logo is not None, "can_edit": user.campus_role == "admin"}


@router.put("/campus/letterhead")
def set_letterhead(body: Letterhead, user: Me, db: DB):
    from ..services.pictures import shrink

    if user.campus_role != "admin":
        raise forbidden("Only the campus office can change the letterhead.")
    i = db.get(Institution, user.institution_id)
    i.address, i.contact = body.address.strip(), body.contact.strip()
    if body.logo is not None:
        i.logo = shrink(body.logo)[1] if body.logo else None
    audit(db, "letterhead", "institution", i.id, "Changed the letterhead", actor_id=user.id)
    db.commit()
    return {"ok": True}


def chase(db) -> int:
    """Once a day, remind whoever a letter is waiting on, from three days before it's needed."""
    rows = db.execute(select(Paper, Event).join(Event, Event.id == Paper.event_id).where(
        Paper.status != "approved", Paper.needed_by < now() + timedelta(days=3), Event.status.not_in(("closed", "cancelled")), Event.ends_at > now(),
        func.coalesce(Paper.reminded_at, Paper.created_at) < now() - timedelta(hours=20)).limit(50).with_for_update(skip_locked=True, of=Paper)).all()
    for p, e in rows:
        p.reminded_at = now()
        waiting = p.status in DECIDE
        tell(db, [p.owner_id or min(organisers(db, e), default=None)], f"{'Still waiting on' if waiting else 'Not sent yet'}: {p.title}",
             f"It's needed by {pdf.day(p.needed_by)}, {pdf.clock(p.needed_by)}.", link=f"/papers/{p.id}", event_id=e.id)
        if waiting and p.decider_id:
            tell(db, [p.decider_id], f"{e.name} is waiting for your answer", p.title, link=f"/papers/{p.id}", event_id=e.id)
    return len(rows)
