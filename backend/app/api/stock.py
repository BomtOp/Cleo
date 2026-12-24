"""One piece of kit up close, and the things that get used up."""
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from ..core.config import settings
from ..core.db import now
from ..core.errors import conflict, forbidden, invalid, not_found
from ..core.history import audit
from ..core.idempotency import Key, once
from ..core.permissions import RANK, club_role, need_club
from ..core.security import DB, Me
from ..models import AssetLog, Booking, Club, Custody, Event, Institution, Resource, StockItem, StockMove, User
from ..services import bookings, kit, pdf
from ..services.notify import tell
from .clubs import get_or_404, names
from .files import download

router = APIRouter(tags=["kit"])


def _rights(db, user: User, r: Resource) -> tuple[bool, bool]:
    """Whether they look after it, and whether they may see who has it."""
    if user.campus_role == "admin":
        return True, True
    rank = RANK[club_role(db, user, r.owner_club_id)] if r.owner_club_id else 0
    return rank >= RANK["lead"], rank >= RANK["member"]


@router.get("/kit/{item_id}")
def item(item_id: int, user: Me, db: DB):
    """Where the sticker's code leads. Anyone on campus can see what it is and when it's free; only its club sees who has it."""
    r = get_or_404(db, Resource, item_id, "item", institution_id=user.institution_id)
    manage, inside = _rights(db, user, r)
    out = db.scalar(select(Custody).where(Custody.resource_id == r.id, Custody.returned_at.is_(None)))
    booked = db.execute(select(Booking, Event.name).join(Event, Event.id == Booking.event_id).where(
        Booking.resource_id == r.id, Booking.status.in_(("confirmed", "requested")), Booking.ends_at > now() - timedelta(days=31)).order_by(Booking.starts_at)).all()
    logs = db.scalars(select(AssetLog).where(AssetLog.resource_id == r.id).order_by(AssetLog.id.desc()).limit(100)).all() if inside else []
    who = names(db, [x.by_id for x in logs] + ([out.holder_id] if out else []))
    mine = bool(out and out.holder_id == user.id)
    return {
        "id": r.id, "tag": kit.tag(r), "name": r.name, "kind": r.kind, "category": r.category, "location": r.location, "status": r.status, "condition": r.condition, "serial": r.serial if inside else "", "value": r.value if inside else 0,
        "check_every": r.check_every, "checked_at": r.checked_at, "check_due": kit.check_due(r), "club": {"id": r.owner_club_id, "name": db.get(Club, r.owner_club_id).name} if r.owner_club_id else None,
        "can_manage": manage, "inside": inside, "mine": mine, "custody": {"holder": who[out.holder_id] if inside or mine else "someone", "due_at": out.due_at, "overdue": out.due_at < now()} if out else None,
        "bookings": [{"id": b.id, "event": n, "starts_at": b.starts_at, "ends_at": b.ends_at, "status": b.status} for b, n in booked],
        "history": [{"kind": x.kind, "note": x.note, "cost": x.cost, "by": who.get(x.by_id), "at": x.at} for x in logs], "spent": sum(x.cost for x in logs)}


class ItemIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    category: str = Field(min_length=2, max_length=40)
    location: str = Field("", max_length=80)
    serial: str = Field("", max_length=60)
    value: int = Field(0, ge=0, le=10_000_000)
    check_every: int = Field(0, ge=0, le=1000)
    condition: Literal["new", "good", "worn"] | None = None


def _mine(db, user: User, item_id: int) -> Resource:
    r = get_or_404(db, Resource, item_id, "item", institution_id=user.institution_id)
    if not _rights(db, user, r)[0]:
        raise forbidden("Only a lead of the club that owns it can do that.")
    db.refresh(r, with_for_update=True)
    return r


@router.put("/kit/{item_id}")
def change_item(item_id: int, body: ItemIn, user: Me, db: DB):
    r = _mine(db, user, item_id)
    for k, v in body.model_dump(exclude={"condition"}).items():
        setattr(r, k, v)
    if body.condition and r.status == "ok":
        r.condition = body.condition
    db.commit()
    return {"ok": True}


class Report(BaseModel):
    kind: Literal["damaged", "missing", "repair", "found", "repaired", "checked"]
    note: str = Field("", max_length=300)
    cost: int = Field(0, ge=0, le=10_000_000)


@router.post("/kit/{item_id}/report")
def report_item(item_id: int, body: Report, user: Me, db: DB):
    r = get_or_404(db, Resource, item_id, "item", institution_id=user.institution_id)
    holding = db.scalar(select(Custody.id).where(Custody.resource_id == r.id, Custody.returned_at.is_(None), Custody.holder_id == user.id))
    if not (holding and body.kind in ("damaged", "missing") and not body.cost):  # whoever has it can say it broke
        r = _mine(db, user, item_id)
    if body.kind in ("damaged", "missing") and r.condition == body.kind:
        raise conflict("already", "That's already on record.")
    if body.kind in ("found", "repaired") and r.status == "ok":
        raise conflict("already", f"{r.name} is already working.")
    if body.kind == "found" and r.condition != "missing":
        raise conflict("not_missing", f"{r.name} isn't missing.")
    if body.kind == "checked" and r.status != "ok":
        raise conflict("broken", "Mark it as repaired first.")
    kit.report(db, r, body.kind, body.note, by=user, cost=body.cost)
    if holding and r.owner_club_id:
        tell(db, set(bookings.club_leads(db, r.owner_club_id)) - {user.id}, f"{r.name} is {body.kind}", body.note, link=f"/kit/{r.id}")
    db.commit()
    return {"ok": True}


# ---- stock

class StockIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    unit: str = Field("pieces", min_length=1, max_length=20)
    amount: int = Field(0, ge=0, le=1_000_000)
    low_at: int = Field(0, ge=0, le=1_000_000)
    location: str = Field("", max_length=80)


@router.get("/clubs/{club_id}/stock")
def stock(club_id: int, user: Me, db: DB):
    need_club(db, user, club_id, "member")
    rows = db.scalars(select(StockItem).where(StockItem.club_id == club_id).order_by(StockItem.name)).all()
    moves = db.execute(select(StockMove, StockItem.name, Event.name).join(StockItem, StockItem.id == StockMove.item_id).outerjoin(Event, Event.id == StockMove.event_id).where(StockItem.club_id == club_id).order_by(StockMove.id.desc()).limit(30)).all()
    who = names(db, [m.by_id for m, _, _ in moves])
    events = db.scalars(select(Event).where(Event.club_id == club_id, Event.status.not_in(("closed", "cancelled"))).order_by(Event.starts_at))
    return {"items": [{"id": s.id, "name": s.name, "unit": s.unit, "amount": s.amount, "low_at": s.low_at, "low": s.amount <= s.low_at, "location": s.location} for s in rows],
            "moves": [{"id": m.id, "item": n, "change": m.change, "note": m.note, "event": e, "by": who.get(m.by_id), "at": m.at} for m, n, e in moves], "events": [{"id": e.id, "name": e.name} for e in events]}


@router.post("/clubs/{club_id}/stock", status_code=201)
def add_stock(club_id: int, body: StockIn, user: Me, db: DB):
    need_club(db, user, club_id, "lead")
    if db.scalar(select(StockItem.id).where(StockItem.club_id == club_id, func.lower(StockItem.name) == body.name.strip().lower())):
        raise conflict("already", "That's on the list already. Add to its count instead.")
    s = StockItem(club_id=club_id, **body.model_dump() | {"name": body.name.strip()})
    db.add(s)
    db.flush()
    if s.amount:
        db.add(StockMove(item_id=s.id, change=s.amount, note="First count", by_id=user.id))
    db.commit()
    return {"id": s.id}


class Move(BaseModel):
    change: int = Field(ge=-1_000_000, le=1_000_000)
    note: str = Field("", max_length=120)
    event_id: int | None = None


@router.post("/stock/{stock_id}/move")
def move_stock(stock_id: int, body: Move, user: Me, db: DB, key: Key = None):
    """Members can take things out. Only a lead can put more in, so the count means something."""
    s = get_or_404(db, StockItem, stock_id, "item")
    need_club(db, user, s.club_id, "member" if body.change < 0 else "lead")
    if not body.change:
        raise invalid("Say how many.")
    if body.event_id:
        get_or_404(db, Event, body.event_id, "event", club_id=s.club_id)

    def work():
        db.refresh(s, with_for_update=True)
        if s.amount + body.change < 0:
            raise conflict("not_enough", f"There {'is' if s.amount == 1 else 'are'} only {s.amount} {s.unit} left.")
        was = s.amount
        s.amount += body.change
        db.add(StockMove(item_id=s.id, change=body.change, note=body.note.strip(), event_id=body.event_id, by_id=user.id))
        if was > s.low_at >= s.amount:
            tell(db, bookings.club_leads(db, s.club_id), f"Running low on {s.name}", f"{s.amount} {s.unit} left.", link=f"/clubs/{s.club_id}/stock")
        return {"amount": s.amount}

    return once(db, user, key, work)


@router.delete("/stock/{stock_id}")
def drop_stock(stock_id: int, user: Me, db: DB):
    s = get_or_404(db, StockItem, stock_id, "item")
    need_club(db, user, s.club_id, "lead")
    audit(db, "stock_deleted", "stock_item", s.id, f"{s.name}, {s.amount} {s.unit}", actor_id=user.id, club_id=s.club_id)
    db.delete(s)
    db.commit()
    return {"ok": True}


# ---- on paper

@download("kit-tags")
def stickers(db, user: User, item: int):
    """A sheet of stickers to cut out, one for each thing the club owns."""
    club = need_club(db, user, item, "lead")
    rows = db.scalars(select(Resource).where(Resource.owner_club_id == club.id, Resource.kind == "equipment").order_by(Resource.name)).all()
    if not rows:
        raise not_found("kit")
    return f"{club.name} kit stickers.pdf", "application/pdf", lambda: pdf.stickers(club.name, [(r.name, kit.tag(r), f"{settings.web_origin}/kit/{r.id}") for r in rows])


@download("kit-list")
def kit_list(db, user: User, item: int):
    club = need_club(db, user, item, "lead")

    def make() -> bytes:
        rows = db.scalars(select(Resource).where(Resource.owner_club_id == club.id).order_by(Resource.name)).all()
        out = dict(db.execute(select(Custody.resource_id, User.name).join(User, User.id == Custody.holder_id).where(Custody.returned_at.is_(None))).all())
        items = db.scalars(select(StockItem).where(StockItem.club_id == club.id).order_by(StockItem.name)).all()
        story = [pdf.p("Kit register", pdf.H1), pdf.p(f"{club.name}, {pdf.day(now())}. {len(rows)} things, worth {pdf.money(sum(r.value for r in rows))}."), pdf.Spacer(1, 8),
                 pdf.table(["Tag", "What", "Condition", "Where", "Worth"], [[kit.tag(r), r.name, r.condition.capitalize(), f"With {out[r.id]}" if r.id in out else r.location, pdf.money(r.value) if r.value else ""] for r in rows], [2, 4, 2, 4, 2], (4,))]
        if items:
            story += [pdf.p("Things that get used up", pdf.H2), pdf.table(["What", "Left", "Where"], [[s.name, f"{s.amount} {s.unit}", s.location] for s in items], [4, 2, 4])]
        return pdf.page(db.get(Institution, club.institution_id), f"Kit register, {club.name}", story, club=club.name)
    return f"{club.name} kit register.pdf", "application/pdf", make
