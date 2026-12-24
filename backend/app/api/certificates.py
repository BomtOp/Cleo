"""Certificates, given out from what the records say, and a page where anyone can check one is real."""
import secrets
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from ..core.config import settings
from ..core.db import now
from ..core.errors import conflict, invalid, not_found
from ..core.history import audit
from ..core.idempotency import Key, once
from ..core.permissions import MANAGE, event_role, get_event
from ..core.security import DB, Me
from ..models import Assignment, Certificate, Club, Event, EventMember, EventPost, Institution, Registration, Task, User
from ..services import pdf
from ..services.notify import tell
from .clubs import get_or_404
from .files import download
from .identity import passport, passport_code

router = APIRouter(tags=["certificates"])
KINDS = {"volunteer": "Volunteer", "committee": "Organising committee", "taking_part": "Took part", "winner": "Winner"}


def earned(db, e: Event) -> list[dict]:
    """Who the records say has earned one: finished shifts, a place on the committee, or a scan at the door."""
    out = {}
    for u, name, secs, jobs in db.execute(select(User.id, User.name, func.sum(func.extract("epoch", Assignment.ends_at - Assignment.starts_at)), func.count()).select_from(Assignment).join(Task).join(User, User.id == Assignment.user_id).where(
            Task.event_id == e.id, Assignment.status == "completed").group_by(User.id, User.name)):
        out[u, "volunteer"] = {"name": name, "hours": round(float(secs) / 3600, 1), "detail": f"{jobs} {'shift' if jobs == 1 else 'shifts'}"}
    for u, name, title in db.execute(select(User.id, User.name, EventPost.title).join(EventPost, EventPost.user_id == User.id).where(EventPost.event_id == e.id, EventPost.level != "volunteer").order_by(EventPost.id.desc())):
        out[u, "committee"] = {"name": name, "hours": 0, "detail": title}
    for u, name, role in db.execute(select(User.id, User.name, EventMember.role).join(EventMember, EventMember.user_id == User.id).where(EventMember.event_id == e.id)):
        out.setdefault((u, "committee"), {"name": name, "hours": 0, "detail": "Event head" if role == "lead" else "Organiser"})
    for u, name in db.execute(select(User.id, User.name).join(Registration, Registration.user_id == User.id).where(Registration.event_id == e.id, Registration.checked_in_at.is_not(None))):
        out[u, "taking_part"] = {"name": name, "hours": 0, "detail": ""}
    return [{"user_id": u, "kind": k, **v} for (u, k), v in sorted(out.items(), key=lambda x: (list(KINDS).index(x[0][1]), x[1]["name"]))]


@router.get("/events/{event_id}/certificates")
def certificates(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE, "faculty")
    given = db.scalars(select(Certificate).where(Certificate.event_id == e.id).order_by(Certificate.id.desc())).all()
    have = {(c.user_id, c.kind) for c in given}
    return {"over": e.status in ("wrap_up", "closed"), "can_manage": event_role(db, user, e) in MANAGE, "kinds": KINDS, "ready": [x for x in earned(db, e) if (x["user_id"], x["kind"]) not in have],
            "given": [{"id": c.id, "user_id": c.user_id, "name": c.user.name, "kind": c.kind, "detail": c.detail, "hours": c.hours, "code": c.code, "issued_at": c.issued_at, "cancelled_at": c.cancelled_at, "cancelled_why": c.cancelled_why} for c in given]}


def _over(e: Event) -> None:
    if e.status not in ("wrap_up", "closed"):
        raise conflict("not_over", "Certificates come after the event. Finish it first.")


def _give(db, e: Event, user: User, uid: int, kind: str, detail: str, hours: float) -> None:
    c = Certificate(event_id=e.id, user_id=uid, kind=kind, detail=detail, hours=hours, code=f"CLEO-{secrets.token_hex(4).upper()}", issued_by=user.id)
    db.add(c)
    tell(db, [uid], f"Your certificate from {e.name} is ready", KINDS[kind], link="/me/passport", event_id=e.id)


class Issue(BaseModel):
    kind: Literal["volunteer", "committee", "taking_part"]
    leave_out: list[int] = Field([], max_length=500)


@router.post("/events/{event_id}/certificates", status_code=201)
def issue(event_id: int, body: Issue, user: Me, db: DB, key: Key = None):
    """Gives one to everyone who earned it. Pressing again only adds people who don't have theirs yet."""
    e = get_event(db, user, event_id, *MANAGE)
    _over(e)

    def work():
        db.execute(select(Event.id).where(Event.id == e.id).with_for_update())
        have = set(db.scalars(select(Certificate.user_id).where(Certificate.event_id == e.id, Certificate.kind == body.kind)))
        new = [x for x in earned(db, e) if x["kind"] == body.kind and x["user_id"] not in have and x["user_id"] not in body.leave_out]
        for x in new:
            _give(db, e, user, x["user_id"], body.kind, x["detail"], x["hours"])
        if new:
            audit(db, "certificates_issued", "event", e.id, f"{len(new)}, {KINDS[body.kind]}", actor_id=user.id, event_id=e.id)
        return {"made": len(new)}

    return once(db, user, key, work)


class Winner(BaseModel):
    user_id: int
    detail: str = Field(min_length=3, max_length=100)  # "First place, Robo Race"


@router.post("/events/{event_id}/certificates/winner", status_code=201)
def winner(event_id: int, body: Winner, user: Me, db: DB):
    """Who won isn't on record anywhere else, so an organiser says so, and their name stays on it."""
    e = get_event(db, user, event_id, *MANAGE)
    _over(e)
    who = get_or_404(db, User, body.user_id, "person", institution_id=user.institution_id)
    if db.scalar(select(Certificate.id).where(Certificate.event_id == e.id, Certificate.user_id == who.id, Certificate.kind == "winner")):
        raise conflict("already", f"{who.name} has a winner's certificate already.")
    if not db.scalar(select(Registration.id).where(Registration.event_id == e.id, Registration.user_id == who.id, Registration.status == "confirmed")):
        raise invalid(f"{who.name} didn't have a ticket for this event.")
    _give(db, e, user, who.id, "winner", body.detail.strip(), 0)
    audit(db, "certificates_issued", "event", e.id, f"{who.name}: {body.detail}", actor_id=user.id, event_id=e.id)
    db.commit()
    return {"ok": True}


class Cancel(BaseModel):
    why: str = Field(min_length=3, max_length=200)


@router.post("/certificates/{certificate_id}/cancel")
def cancel(certificate_id: int, body: Cancel, user: Me, db: DB):
    """A wrong one is cancelled, never erased, so its printed code says so."""
    c = get_or_404(db, Certificate, certificate_id, "certificate")
    e = get_event(db, user, c.event_id, *MANAGE)
    if c.cancelled_at:
        raise conflict("already", "It's cancelled already.")
    c.cancelled_at, c.cancelled_why = now(), body.why.strip()
    audit(db, "certificate_cancelled", "certificate", c.id, f"{c.user.name}: {body.why}", actor_id=user.id, event_id=e.id)
    tell(db, [c.user_id], f"Your certificate from {e.name} was cancelled", c.cancelled_why, link="/me/passport", event_id=e.id)
    db.commit()
    return {"ok": True}


@router.get("/verify/{code}")
def verify(code: str, db: DB):
    """Open to anyone holding the certificate. It repeats what's printed on it, and whether it still counts."""
    c = db.scalar(select(Certificate).where(Certificate.code == code.strip().upper()))
    if c is None:
        raise not_found("certificate")
    e = db.get(Event, c.event_id)
    return {"name": c.user.name, "event": e.name, "club": db.get(Club, e.club_id).name, "institution": db.get(Institution, e.institution_id).name, "kind": KINDS[c.kind], "detail": c.detail, "hours": c.hours, "event_on": e.starts_at, "issued_at": c.issued_at, "code": c.code, "valid": c.cancelled_at is None}


@download("certificate")
def certificate_pdf(db, user: User, item: int):
    c = get_or_404(db, Certificate, item, "certificate")
    e = db.get(Event, c.event_id)
    if c.user_id != user.id:
        get_event(db, user, e.id, *MANAGE)
    if c.cancelled_at:
        raise conflict("cancelled", "This certificate was cancelled.")

    def make() -> bytes:
        inst, club, by = db.get(Institution, e.institution_id), db.get(Club, e.club_id), db.get(User, c.issued_by) if c.issued_by else None
        line = {"volunteer": f"volunteered at {e.name}", "committee": f"was on the organising committee of {e.name}", "taking_part": f"took part in {e.name}", "winner": f"won at {e.name}"}[c.kind]
        detail = ", ".join(x for x in (c.detail, f"{c.hours:g} {'hour' if c.hours == 1 else 'hours'}" if c.hours else "", f"held by {club.name} on {pdf.day(e.starts_at)}") if x)
        heading = {"volunteer": "Certificate of thanks", "committee": "Certificate of service", "taking_part": "Certificate of participation", "winner": "Certificate of achievement"}[c.kind]
        return pdf.certificate(inst, name=c.user.name, line=line, detail=detail, code=c.code, link=f"{settings.web_origin}/verify/{c.code}", on=c.issued_at, signed=[(by.name if by else club.name, f"For {club.name}"), ("", "Faculty coordinator")], heading=heading)
    return f"{c.user.name}, {e.name}.pdf", "application/pdf", make


@router.get("/me/certificates")
def mine(user: Me, db: DB):
    rows = db.execute(select(Certificate, Event.name, Event.id).join(Event, Event.id == Certificate.event_id).where(Certificate.user_id == user.id).order_by(Certificate.id.desc())).all()
    return [{"id": c.id, "event": n, "event_id": i, "kind": KINDS[c.kind], "detail": c.detail, "hours": c.hours, "code": c.code, "issued_at": c.issued_at, "cancelled_why": c.cancelled_why if c.cancelled_at else None} for c, n, i in rows]


@download("record")
def record_pdf(db, user: User, item: int):
    """Someone's whole volunteering record, for a job or a scholarship. Only ever their own."""
    def make() -> bytes:
        d = passport(db, user)
        came = d["attendance"]
        story = [pdf.p("Volunteer passport", pdf.H1), pdf.p(user.name, pdf.H2), pdf.facts([("Course", ", ".join(x for x in (user.department, user.study_year) if x)), ("Events", str(d["events"])), ("Hours", f"{d['hours']:g}"),
                 ("Turned up for", f"{came['came']} of {came['all']} shifts" if came["all"] else ""), ("Checked skills", ", ".join(d["verified_skills"]))])]
        if d["posts"]:
            story += [pdf.p("Places held", pdf.H2), pdf.table(["Place", "Event", "Did"], [[x["title"], x["event"], x["responsibilities"]] for x in d["posts"]], [3, 3, 4])]
        if d["work"]:
            hours = lambda w: round((w["ends_at"] - w["starts_at"]).total_seconds() / 3600, 1)
            story += [pdf.p("Shifts finished", pdf.H2), pdf.table(["What", "Department", "Event", "When", "Hours"], [[w["title"], w["team"] or "", w["event"], pdf.day(w["starts_at"]), f"{hours(w):g}"] for w in d["work"]], [4, 2.5, 3.5, 2.5, 1.2], (4,))]
        if d["certificates"]:
            story += [pdf.p("Certificates", pdf.H2), pdf.table(["For", "Event", "Code"], [[KINDS[c["kind"]] + (f", {c['detail']}" if c["detail"] else ""), c["event"], c["code"]] for c in d["certificates"]], [4, 4, 2.5])]
        story += [pdf.Spacer(1, 6), pdf.p(f"Check this record: {settings.web_origin}/passport/{user.id}/{passport_code(user)}", pdf.SMALL)]
        return pdf.page(db.get(Institution, user.institution_id), f"Volunteer passport, {user.name}", story, foot=f"Printed {pdf.day(now())}. Counted from finished shifts in Cleo.")
    return f"{user.name} volunteer passport.pdf", "application/pdf", make
