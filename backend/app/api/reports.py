"""The report an event hands in when it's over, the edition before it, and what differed from the plan."""
from typing import Literal

from fastapi import APIRouter
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from ..core.db import now
from ..core.errors import conflict, forbidden, invalid
from ..core.history import audit
from ..core.permissions import MANAGE, event_role, get_event
from ..core.security import DB, Me
from ..models import Event, EventReport, ReportVersion, User
from ..services import report
from ..services.crew import organisers
from ..services.notify import tell
from .clubs import get_or_404, names
from .files import download

router = APIRouter(tags=["reports"])
OFFICE = (*MANAGE, "faculty")
NEXT = {"draft": {"submitted"}, "submitted": {"reviewed", "approved", "draft"}, "reviewed": {"approved", "draft"}, "approved": set()}


def _row(db, e: Event) -> EventReport:
    db.execute(insert(EventReport).values(event_id=e.id, words={}).on_conflict_do_nothing())
    return db.get(EventReport, e.id)


@router.get("/events/{event_id}/final-report")
def read(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *OFFICE)
    r = _row(db, e)
    db.commit()
    d = report.gather(db, e)
    old = report.earlier(db, e)
    versions = db.scalars(select(ReportVersion).where(ReportVersion.event_id == e.id).order_by(ReportVersion.version.desc())).all()
    who = names(db, [v.by_id for v in versions] + [r.updated_by])
    before = db.scalars(select(Event).where(Event.club_id == e.club_id, Event.id != e.id, Event.status == "closed", Event.starts_at < e.starts_at).order_by(Event.starts_at.desc())).all()
    role = event_role(db, user, e)
    return {
        "status": r.status, "template": r.template, "version": r.version, "remarks": r.remarks, "words": {k: r.words.get(k, "") for k in report.WORDS}, "labels": report.WORDS, "templates": report.TEMPLATES, "data": d,
        "over": e.status in ("wrap_up", "closed"), "can_edit": role in MANAGE and r.status == "draft", "can_check": user.campus_role in ("faculty", "admin") and r.status in ("submitted", "reviewed"),
        "autopsy": report.autopsy(d), "previous": {"id": old.id, "name": old.name, "chosen": e.previous_id == old.id} if old else None, "compare": report.compare(d, report.gather(db, old)) if old else [],
        "editions": [{"id": x.id, "name": x.name} for x in before], "versions": [{"id": v.id, "version": v.version, "at": v.at, "by": who.get(v.by_id), "template": report.TEMPLATES[v.template]} for v in versions],
        "updated_by": who.get(r.updated_by), "updated_at": r.updated_at if r.updated_by else None}


class Words(BaseModel):
    template: Literal["full", "short", "money"] = "full"
    words: dict[str, str] = Field(max_length=10)


@router.put("/events/{event_id}/final-report")
def write(event_id: int, body: Words, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    r = _row(db, e)
    db.refresh(r, with_for_update=True)
    if r.status != "draft":
        raise conflict("sent", "This report has been sent in. It has to come back before you can change it.")
    if set(body.words) - set(report.WORDS) or any(len(v) > 4000 for v in body.words.values()):
        raise invalid("One of the boxes is too long. Keep each under 4,000 letters.")
    r.words, r.template, r.updated_by, r.updated_at = body.words, body.template, user.id, now()
    db.commit()
    return {"ok": True}


class Move(BaseModel):
    to: Literal["draft", "submitted", "reviewed", "approved"]
    remarks: str = Field("", max_length=1000)


@router.post("/events/{event_id}/final-report/status")
def move(event_id: int, body: Move, user: Me, db: DB):
    e = get_event(db, user, event_id, *OFFICE)
    r = _row(db, e)
    db.refresh(r, with_for_update=True)
    if body.to not in NEXT[r.status]:
        raise conflict("moved_on", "This report has already moved on. Have another look.")
    if body.to == "submitted":
        if event_role(db, user, e) not in MANAGE:
            raise forbidden("Only this event's organisers can send the report in.")
        if e.status not in ("wrap_up", "closed"):
            raise conflict("not_over", "Send the report once the event is wrapping up.")
        # The figures are frozen here, so a version always shows what its readers saw.
        db.add(ReportVersion(event_id=e.id, version=r.version, template=r.template, data=jsonable_encoder({"figures": report.gather(db, e), "words": r.words, "lessons": e.lessons}), by_id=user.id))
        tell(db, db.scalars(select(User.id).where(User.institution_id == e.institution_id, User.campus_role == "faculty")), f"{e.name}: the report is ready", "Have a look and approve it, or send it back.", link=f"/events/{e.id}/final-report", event_id=e.id)
    else:
        if user.campus_role not in ("faculty", "admin"):
            raise forbidden("Faculty or the campus office decide this.")
        if body.to == "draft":
            if not body.remarks.strip():
                raise invalid("Say what needs changing.")
            r.version += 1
        tell(db, organisers(db, e), f"{e.name}: the report {({'draft': 'needs changes', 'reviewed': 'has been read', 'approved': 'is approved'})[body.to]}", body.remarks, link=f"/events/{e.id}/final-report", event_id=e.id)
    r.status, r.remarks = body.to, body.remarks.strip()
    audit(db, f"report_{body.to}", "event", e.id, body.remarks or f"Version {r.version}", actor_id=user.id, event_id=e.id)
    db.commit()
    return {"ok": True}


@download("report")
def report_pdf(db, user: User, item: int):
    e = get_event(db, user, item, *OFFICE)
    r = _row(db, e)
    return f"{e.name} report.pdf", "application/pdf", lambda: report.to_pdf(db, e, r, frozen(db, e, r))


def frozen(db, e: Event, r: EventReport) -> dict:
    """A draft shows today's figures. A report that was sent in shows the ones it was sent with."""
    if r.status == "draft":
        return report.gather(db, e)
    return thaw(db.scalar(select(ReportVersion).where(ReportVersion.event_id == e.id).order_by(ReportVersion.version.desc()).limit(1)).data["figures"])


def thaw(d: dict) -> dict:
    """Dates are kept as text in a saved version; the PDF needs them as dates again."""
    from datetime import datetime

    at = lambda x: datetime.fromisoformat(x) if x else None
    return {**d, "programme": [{**i, "planned": at(i["planned"]), "began": at(i["began"])} for i in d["programme"]], "papers": [{**x, "at": at(x["at"])} for x in d["papers"]]}


@download("report-version")
def old_version(db, user: User, item: int):
    v = get_or_404(db, ReportVersion, item, "version")
    e = get_event(db, user, v.event_id, *OFFICE)
    r = EventReport(event_id=e.id, template=v.template, status="submitted", words=v.data["words"], version=v.version)
    return f"{e.name} report, version {v.version}.pdf", "application/pdf", lambda: report.to_pdf(db, e, r, thaw(v.data["figures"]))
