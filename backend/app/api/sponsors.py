"""Sponsors, from the first proposal to showing them that every promise was kept."""
import secrets
from datetime import timedelta
from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import AfterValidator, BaseModel, Field
from sqlalchemy import func, or_, select

from ..core.db import now
from ..core.errors import conflict, invalid, not_found
from ..core.history import audit
from ..core.permissions import PUBLIC, may_run, need_area
from ..core.security import DB, Me
from ..models import BudgetLine, Club, Contact, Event, Institution, Photo, Registration, Review, SponsorDeliverable, SponsorPackage, Sponsorship, User
from ..services import pdf
from ..services.pictures import shrink
from .clubs import get_or_404
from .files import download
from .photos import Upload, open_event
from .reach import https_only

router = APIRouter(tags=["sponsors"])


class PackageIn(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    amount: int = Field(ge=0, le=100_000_000)
    benefits: list[Annotated[str, Field(min_length=2, max_length=120)]] = Field([], max_length=12)
    places: int | None = Field(None, ge=1, le=100)


def _out(db, s: Sponsorship, promises: list[SponsorDeliverable], packages: dict) -> dict:
    mine = [p for p in promises if p.contact_id == s.contact_id]
    return {"id": s.id, "name": s.contact.name, "contact_id": s.contact_id, "reach": s.contact.reach, "status": s.status, "package_id": s.package_id, "package": packages.get(s.package_id), "amount": s.amount, "paid": s.paid, "paid_at": s.paid_at,
            "logo": s.logo, "placement": s.placement, "link": s.link, "show": s.show, "notes": s.notes, "kept": sum(p.done_at is not None for p in mine),
            "promises": [{"id": p.id, "title": p.title, "due_at": p.due_at, "done_at": p.done_at, "proof": p.proof, "late": p.done_at is None and p.due_at < now()} for p in mine]}


@router.get("/events/{event_id}/sponsors")
def sponsors(event_id: int, user: Me, db: DB):
    e = need_area(db, user, event_id, "sponsors", look=True)
    packs = db.scalars(select(SponsorPackage).where(SponsorPackage.event_id == e.id).order_by(SponsorPackage.amount.desc())).all()
    promises = db.scalars(select(SponsorDeliverable).where(SponsorDeliverable.event_id == e.id).order_by(SponsorDeliverable.due_at)).all()
    rows = db.scalars(select(Sponsorship).where(Sponsorship.event_id == e.id).order_by(Sponsorship.amount.desc(), Sponsorship.id)).all()
    agreed = [s for s in rows if s.status == "agreed"]
    return {
        "can_manage": may_run(db, user, e, "sponsors"),
        "packages": [{"id": p.id, "name": p.name, "amount": p.amount, "benefits": p.benefits, "places": p.places, "taken": sum(s.package_id == p.id for s in agreed)} for p in packs],
        "sponsors": [_out(db, s, promises, {p.id: p.name for p in packs}) for s in rows],
        "totals": {"agreed": sum(s.amount for s in agreed), "paid": sum(s.paid for s in agreed), "asked": sum(s.amount for s in rows if s.status == "proposed"), "promised": len(promises), "kept": sum(p.done_at is not None for p in promises)},
        "contacts": [{"id": c.id, "name": c.name} for c in db.scalars(select(Contact).where(or_(Contact.club_id == e.club_id, Contact.shared), Contact.kind == "sponsor", Contact.id.not_in([s.contact_id for s in rows])).order_by(Contact.name))]}


@router.get("/events/{event_id}/thanks")
def thanks(event_id: int, user: Me, db: DB):
    """The sponsors an event thanks on its own page."""
    return thanks_out(db, open_event(db, user, event_id))


@router.get("/public/events/{slug}/thanks")
def public_thanks(slug: str, db: DB):
    e = db.scalar(select(Event).where(Event.slug == slug, Event.status.in_(PUBLIC)))
    if e is None:
        raise not_found("event")
    return thanks_out(db, e)


def thanks_out(db, e: Event) -> list[dict]:
    rows = db.scalars(select(Sponsorship).where(Sponsorship.event_id == e.id, Sponsorship.status == "agreed", Sponsorship.show).order_by(Sponsorship.amount.desc(), Sponsorship.id))
    return [{"id": s.id, "name": s.contact.name, "logo": s.logo, "link": s.link} for s in rows]


# ---- packages

@router.post("/events/{event_id}/packages", status_code=201)
def add_package(event_id: int, body: PackageIn, user: Me, db: DB):
    e = need_area(db, user, event_id, "sponsors")
    if db.scalar(select(SponsorPackage.id).where(SponsorPackage.event_id == e.id, func.lower(SponsorPackage.name) == body.name.strip().lower())):
        raise conflict("already", "There's a package with that name.")
    p = SponsorPackage(event_id=e.id, **body.model_dump() | {"name": body.name.strip()})
    db.add(p)
    db.commit()
    return {"id": p.id}


@router.put("/packages/{package_id}")
def change_package(package_id: int, body: PackageIn, user: Me, db: DB):
    p = get_or_404(db, SponsorPackage, package_id, "package")
    need_area(db, user, p.event_id, "sponsors")
    for k, v in body.model_dump().items():
        setattr(p, k, v)
    db.commit()
    return {"ok": True}


@router.delete("/packages/{package_id}")
def drop_package(package_id: int, user: Me, db: DB):
    p = get_or_404(db, SponsorPackage, package_id, "package")
    need_area(db, user, p.event_id, "sponsors")
    if db.scalar(select(Sponsorship.id).where(Sponsorship.package_id == p.id, Sponsorship.status == "agreed")):
        raise conflict("in_use", "A sponsor agreed to this one, so it stays.")
    db.delete(p)
    db.commit()
    return {"ok": True}


# ---- deals

class NewSponsor(BaseModel):
    contact_id: int | None = None
    name: str = Field("", max_length=80)  # someone new; they're added to the club's contacts
    reach: str = Field("", max_length=120)
    package_id: int | None = None
    amount: int | None = Field(None, ge=0, le=100_000_000)


@router.post("/events/{event_id}/sponsors", status_code=201)
def add_sponsor(event_id: int, body: NewSponsor, user: Me, db: DB):
    e = need_area(db, user, event_id, "sponsors")
    pack = get_or_404(db, SponsorPackage, body.package_id, "package", event_id=e.id) if body.package_id else None
    if body.contact_id:
        c = get_or_404(db, Contact, body.contact_id, "contact")
        if c.club_id != e.club_id and not c.shared:
            raise not_found("contact")
        if db.scalar(select(Sponsorship.id).where(Sponsorship.event_id == e.id, Sponsorship.contact_id == c.id)):
            raise conflict("already", f"{c.name} is on the list already.")
    else:
        if len(body.name.strip()) < 2:
            raise invalid("Say who the sponsor is.")
        c = Contact(club_id=e.club_id, kind="sponsor", name=body.name.strip(), reach=body.reach.strip())
        db.add(c)
        db.flush()
    s = Sponsorship(event_id=e.id, contact_id=c.id, package_id=pack and pack.id, amount=body.amount if body.amount is not None else pack.amount if pack else 0)
    db.add(s)
    db.commit()
    return {"id": s.id}


class SponsorEdit(BaseModel):
    """Only what's sent changes."""
    package_id: int | None = None
    amount: int | None = Field(None, ge=0, le=100_000_000)
    placement: str | None = Field(None, max_length=120)
    link: Annotated[str, Field(max_length=300), AfterValidator(lambda v: https_only(v) if v.strip() else "")] | None = None
    show: bool | None = None
    notes: str | None = Field(None, max_length=1000)


def _deal(db, user: User, sponsorship_id: int) -> tuple[Sponsorship, Event]:
    s = get_or_404(db, Sponsorship, sponsorship_id, "sponsor")
    e = need_area(db, user, s.event_id, "sponsors")
    db.refresh(s, with_for_update=True)
    return s, e


@router.patch("/sponsors/{sponsorship_id}")
def change_sponsor(sponsorship_id: int, body: SponsorEdit, user: Me, db: DB):
    s, e = _deal(db, user, sponsorship_id)
    new = body.model_dump(exclude_unset=True)
    if s.status == "agreed" and new.keys() & {"package_id", "amount"}:
        raise conflict("agreed", "They agreed to this. Set it back to proposed to change the terms.")
    if new.get("package_id"):
        get_or_404(db, SponsorPackage, new["package_id"], "package", event_id=e.id)
    for k, v in new.items():
        if v is not None or k == "package_id":
            setattr(s, k, v)
    db.commit()
    return {"ok": True}


@router.put("/sponsors/{sponsorship_id}/logo")
def sponsor_logo(sponsorship_id: int, body: Upload, user: Me, db: DB):
    s, e = _deal(db, user, sponsorship_id)
    if s.logo and (old := db.scalar(select(Photo).where(Photo.key == s.logo))):
        db.delete(old)
    full, thumb, w, h = shrink(body.data)
    p = Photo(key=secrets.token_urlsafe(16), event_id=e.id, user_id=user.id, kind="logo", full=full, thumb=thumb, width=w, height=h)
    db.add(p)
    s.logo = p.key
    db.commit()
    return {"logo": s.logo}


class Status(BaseModel):
    status: Literal["idea", "proposed", "agreed", "declined"]


@router.post("/sponsors/{sponsorship_id}/status")
def set_status(sponsorship_id: int, body: Status, user: Me, db: DB):
    """Agreeing writes the money into the budget and the package's benefits onto the list of promises, once."""
    s, e = _deal(db, user, sponsorship_id)
    if s.status == body.status:
        raise conflict("already", "It already says that.")
    if s.paid and body.status != "agreed":
        raise conflict("paid", "They have paid, so this deal stays agreed.")
    if body.status == "agreed":
        pack = None
        if s.package_id:
            pack = db.scalar(select(SponsorPackage).where(SponsorPackage.id == s.package_id).with_for_update())
            taken = db.scalar(select(func.count()).select_from(Sponsorship).where(Sponsorship.package_id == pack.id, Sponsorship.status == "agreed"))
            if pack.places and taken >= pack.places:
                raise conflict("full", f"Every {pack.name} place is taken.")
        line = db.scalar(select(BudgetLine).where(BudgetLine.event_id == e.id, BudgetLine.contact_id == s.contact_id, BudgetLine.kind == "income").order_by(BudgetLine.id).limit(1))
        if line is None:
            line = BudgetLine(event_id=e.id, kind="income", label=f"{s.contact.name} sponsorship"[:100], contact_id=s.contact_id, category="sponsors")
            db.add(line)
            db.flush()
        line.planned, s.line_id = s.amount, line.id
        s.paid = min(line.actual, s.amount)  # money already written in the budget counts
        have = set(db.scalars(select(SponsorDeliverable.title).where(SponsorDeliverable.event_id == e.id, SponsorDeliverable.contact_id == s.contact_id)))
        for title in pack.benefits if pack else []:
            if title not in have:
                db.add(SponsorDeliverable(event_id=e.id, contact_id=s.contact_id, title=title, due_at=e.ends_at + timedelta(days=2)))
    elif s.status == "agreed":
        # Backing out: its budget line goes, and so do the promises nobody has kept yet.
        s.show = False
        if s.line_id and (line := db.get(BudgetLine, s.line_id)):
            s.line_id = None
            db.flush()
            if not line.actual:  # money that came in stays in the budget
                db.delete(line)
        for p in db.scalars(select(SponsorDeliverable).where(SponsorDeliverable.event_id == e.id, SponsorDeliverable.contact_id == s.contact_id, SponsorDeliverable.done_at.is_(None))):
            db.delete(p)
    s.status = body.status
    audit(db, f"sponsor_{body.status}", "sponsorship", s.id, f"{s.contact.name}, {pdf.money(s.amount)}", actor_id=user.id, event_id=e.id)
    db.commit()
    return {"ok": True}


class Paid(BaseModel):
    amount: int = Field(gt=0, le=100_000_000)


@router.post("/sponsors/{sponsorship_id}/paid")
def money_came(sponsorship_id: int, body: Paid, user: Me, db: DB):
    """Writes down money that reached the club's own account. Cleo never handles it."""
    s, e = _deal(db, user, sponsorship_id)
    if s.status != "agreed":
        raise conflict("not_agreed", "They haven't agreed yet.")
    if s.paid + body.amount > s.amount:
        raise conflict("too_much", f"Only {pdf.money(s.amount - s.paid)} is still to come.")
    s.paid += body.amount
    s.paid_at = now()
    if s.line_id:
        line = db.scalar(select(BudgetLine).where(BudgetLine.id == s.line_id).with_for_update())
        line.actual += body.amount
    audit(db, "sponsor_paid", "sponsorship", s.id, f"{s.contact.name}, {pdf.money(body.amount)}", actor_id=user.id, event_id=e.id)
    db.commit()
    return {"paid": s.paid}


@router.delete("/sponsors/{sponsorship_id}")
def drop_sponsor(sponsorship_id: int, user: Me, db: DB):
    s, e = _deal(db, user, sponsorship_id)
    if s.status == "agreed":
        raise conflict("agreed", "They agreed to this, so it stays on the record.")
    if s.logo and (old := db.scalar(select(Photo).where(Photo.key == s.logo))):
        db.delete(old)
    db.delete(s)
    db.commit()
    return {"ok": True}


# ---- letters to them

@download("sponsor-proposal")
def proposal(db, user: User, item: int):
    s = get_or_404(db, Sponsorship, item, "sponsor")
    e = need_area(db, user, s.event_id, "sponsors", look=True)

    def make() -> bytes:
        club, inst = db.get(Club, e.club_id), db.get(Institution, e.institution_id)
        packs = db.scalars(select(SponsorPackage).where(SponsorPackage.event_id == e.id).order_by(SponsorPackage.amount.desc())).all()
        story = [pdf.p(f"Sponsor {e.name}", pdf.H1), pdf.p(f"For {s.contact.name}. {pdf.day(now())}.", pdf.SMALL), pdf.Spacer(1, 8),
                 pdf.facts([("When", f"{pdf.day(e.starts_at)}, {pdf.clock(e.starts_at)}"), ("Room for", f"{e.capacity} people"), ("Organised by", club.name)])]
        for title, text in (("About the event", e.summary), ("What it's for", e.objectives), ("About us", club.about)):
            if text:
                story += [pdf.p(title, pdf.H2), pdf.p(text)]
        if packs:
            story += [pdf.p("Ways to help", pdf.H2), pdf.table(["Package", "Amount", "What you get"], [[p.name, pdf.money(p.amount), "\n".join(p.benefits)] for p in packs], [2.5, 2, 6], (1,))]
        if s.amount:
            pack = next((p.name for p in packs if p.id == s.package_id), "")
            story += [pdf.p("What we suggest", pdf.H2), pdf.p(f"{pack + ', ' if pack else ''}{pdf.money(s.amount)}.")]
        story += [pdf.Spacer(1, 10), pdf.signatures([(user.name, f"For {club.name}")])]
        return pdf.page(inst, f"Sponsor {e.name}", story, club=club.name, foot=f"{e.name}. This is an offer to talk, not a contract.")
    return f"{e.name} proposal, {s.contact.name}.pdf", "application/pdf", make


@download("sponsor-report")
def sponsor_report(db, user: User, item: int):
    s = get_or_404(db, Sponsorship, item, "sponsor")
    e = need_area(db, user, s.event_id, "sponsors", look=True)
    if s.status != "agreed":
        raise conflict("not_agreed", "They haven't agreed yet, so there's nothing to report.")

    def make() -> bytes:
        club, inst = db.get(Club, e.club_id), db.get(Institution, e.institution_id)
        rows = db.scalars(select(SponsorDeliverable).where(SponsorDeliverable.event_id == e.id, SponsorDeliverable.contact_id == s.contact_id).order_by(SponsorDeliverable.due_at)).all()
        came = db.scalar(select(func.count()).select_from(Registration).where(Registration.event_id == e.id, Registration.checked_in_at.is_not(None)))
        n, stars = db.execute(select(func.count(), func.avg(Review.stars)).where(Review.event_id == e.id, ~Review.hidden)).one()
        kept = sum(r.done_at is not None for r in rows)
        story = [pdf.p(f"Thank you, {s.contact.name}", pdf.H1), pdf.p(f"{e.name}, {pdf.day(e.starts_at)}", pdf.H2),
                 pdf.facts([("You gave", f"{pdf.money(s.paid)} of {pdf.money(s.amount)}" if s.paid < s.amount else pdf.money(s.amount)), ("People who came", str(came)), ("Rating", f"{round(float(stars), 1)} out of 5, from {n} reviews" if n else ""), ("Your logo", s.placement)])]
        if rows:
            story += [pdf.p("What we promised", pdf.H2), pdf.p(f"{kept} of {len(rows)} done."), pdf.Spacer(1, 4),
                      pdf.table(["Promise", "Done", "How"], [[r.title, pdf.day(r.done_at) if r.done_at else "Not yet", r.proof] for r in rows], [4, 2, 5])]
        pics = [(p.full, p.caption) for p in db.scalars(select(Photo).where(Photo.event_id == e.id, Photo.kind == "album", ~Photo.hidden, Photo.state == "approved", Photo.agreed).order_by(Photo.featured.desc(), Photo.id).limit(4))]
        if pics:  # this leaves the college, so only photos whose people agreed
            story += [pdf.p("From the day", pdf.H2), *pdf.pictures(pics)]
        story += [pdf.Spacer(1, 10), pdf.signatures([(user.name, f"For {club.name}")])]
        return pdf.page(inst, f"Sponsor report, {s.contact.name}", story, club=club.name, foot=f"{e.name}. Figures come from Cleo's records.")
    return f"{e.name} report for {s.contact.name}.pdf", "application/pdf", make
