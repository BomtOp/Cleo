"""What the media, kit, money, guest and sponsor teams keep track of, and the certificates at the end."""
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..core.db import Base
from .people import Contact, User

_event = lambda: mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
_user = lambda **k: mapped_column(ForeignKey("users.id", ondelete="CASCADE"), **k)
_maybe_user = lambda: mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


# ---- photos

class Album(Base):
    """A named set of an event's photos. Only a public one can be opened without an account."""

    __tablename__ = "albums"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    name: Mapped[str]
    category: Mapped[str] = mapped_column(default="other")
    note: Mapped[str] = mapped_column(default="")
    is_public: Mapped[bool] = mapped_column(default=False)
    code: Mapped[str] = mapped_column(unique=True)  # the unguessable end of its public address
    created_by: Mapped[int | None] = _maybe_user()
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


# ---- kit

class AssetLog(Base):
    """Everything that ever happened to one piece of kit."""

    __tablename__ = "asset_logs"
    __table_args__ = (CheckConstraint("cost >= 0", name="cost"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    resource_id: Mapped[int] = mapped_column(ForeignKey("resources.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str]  # added | out | back | damaged | missing | found | repair | repaired | checked
    note: Mapped[str] = mapped_column(default="")
    cost: Mapped[int] = mapped_column(default=0)  # whole rupees
    event_id: Mapped[int | None] = mapped_column(ForeignKey("events.id", ondelete="SET NULL"))
    by_id: Mapped[int | None] = _maybe_user()
    at: Mapped[datetime] = mapped_column(server_default=func.now())


class StockItem(Base):
    """Things that get used up: tape, badges, water. Counted, not booked."""

    __tablename__ = "stock_items"
    __table_args__ = (CheckConstraint("amount >= 0", name="amount"), UniqueConstraint("club_id", "name"))
    id: Mapped[int] = mapped_column(primary_key=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), index=True)
    name: Mapped[str]
    unit: Mapped[str] = mapped_column(default="pieces")
    amount: Mapped[int] = mapped_column(default=0)
    low_at: Mapped[int] = mapped_column(default=0)
    location: Mapped[str] = mapped_column(default="")


class StockMove(Base):
    __tablename__ = "stock_moves"
    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("stock_items.id", ondelete="CASCADE"), index=True)
    change: Mapped[int]
    note: Mapped[str] = mapped_column(default="")
    event_id: Mapped[int | None] = mapped_column(ForeignKey("events.id", ondelete="SET NULL"))
    by_id: Mapped[int | None] = _maybe_user()
    at: Mapped[datetime] = mapped_column(server_default=func.now())


# ---- money

class Expense(Base):
    """A bill someone sent in. Saying yes adds it to the budget line it belongs to."""

    __tablename__ = "expenses"
    __table_args__ = (CheckConstraint("amount > 0", name="amount"), CheckConstraint("status in ('waiting','approved','rejected','paid')", name="status"))
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    team_id: Mapped[int | None] = mapped_column(ForeignKey("event_teams.id", ondelete="SET NULL"))
    line_id: Mapped[int | None] = mapped_column(ForeignKey("budget_lines.id", ondelete="SET NULL"))
    what: Mapped[str]
    amount: Mapped[int]  # whole rupees
    pay_back: Mapped[bool] = mapped_column(default=True)  # they paid themselves and need it back
    status: Mapped[str] = mapped_column(default="waiting")
    reason: Mapped[str] = mapped_column(default="")
    by_id: Mapped[int] = _user(index=True)
    decided_by: Mapped[int | None] = _maybe_user()
    decided_at: Mapped[datetime | None]
    paid_at: Mapped[datetime | None]
    paid_note: Mapped[str] = mapped_column(default="")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


# ---- sponsors

class SponsorPackage(Base):
    __tablename__ = "sponsor_packages"
    __table_args__ = (CheckConstraint("amount >= 0", name="amount"), UniqueConstraint("event_id", "name"))
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    name: Mapped[str]
    amount: Mapped[int]
    benefits: Mapped[list[str]] = mapped_column(JSONB, default=list)
    places: Mapped[int | None]  # empty means as many as want it


class Sponsorship(Base):
    """One sponsor's deal with one event."""

    __tablename__ = "sponsorships"
    __table_args__ = (UniqueConstraint("event_id", "contact_id"), CheckConstraint("amount >= 0 and paid >= 0", name="money"),
                      CheckConstraint("status in ('idea','proposed','agreed','declined')", name="status"))
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    contact_id: Mapped[int] = mapped_column(ForeignKey("contacts.id"))
    package_id: Mapped[int | None] = mapped_column(ForeignKey("sponsor_packages.id", ondelete="SET NULL"))
    line_id: Mapped[int | None] = mapped_column(ForeignKey("budget_lines.id", ondelete="SET NULL"))  # its line in the budget
    status: Mapped[str] = mapped_column(default="idea")
    amount: Mapped[int] = mapped_column(default=0)
    paid: Mapped[int] = mapped_column(default=0)
    paid_at: Mapped[datetime | None]
    logo: Mapped[str] = mapped_column(default="")
    placement: Mapped[str] = mapped_column(default="")  # where the logo goes
    link: Mapped[str] = mapped_column(default="")
    show: Mapped[bool] = mapped_column(default=False)  # on the event's own page
    notes: Mapped[str] = mapped_column(default="")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    contact: Mapped[Contact] = relationship()


# ---- guests

class GuestCare(Base):
    """Looking after one invited guest. Private to organisers, the hospitality head and the guest's escort."""

    __tablename__ = "guest_care"
    __table_args__ = (CheckConstraint("answer in ('not_asked','invited','yes','no')", name="answer"), CheckConstraint("stage in ('expected','picked_up','here','left')", name="stage"))
    speaker_id: Mapped[int] = mapped_column(ForeignKey("speakers.id", ondelete="CASCADE"), primary_key=True)
    code: Mapped[str] = mapped_column(unique=True)  # the unguessable end of their own invitation page
    answer: Mapped[str] = mapped_column(default="not_asked")
    invited_at: Mapped[datetime | None]
    answered_at: Mapped[datetime | None]
    email: Mapped[str] = mapped_column(default="")
    phone: Mapped[str] = mapped_column(default="")
    party: Mapped[int] = mapped_column(default=1)  # how many people are coming, them included
    food: Mapped[str] = mapped_column(default="")
    needs: Mapped[str] = mapped_column(default="")
    protocol: Mapped[str] = mapped_column(default="")  # who receives them, how they're addressed
    stay: Mapped[str] = mapped_column(default="")
    stay_from: Mapped[datetime | None]
    stay_to: Mapped[datetime | None]
    arrives_at: Mapped[datetime | None]
    arrives_by: Mapped[str] = mapped_column(default="")
    pickup: Mapped[str] = mapped_column(default="")
    leaves_at: Mapped[datetime | None]
    leaves_by: Mapped[str] = mapped_column(default="")
    kit_given: Mapped[bool] = mapped_column(default=False)
    escort_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    stage: Mapped[str] = mapped_column(default="expected")
    stage_at: Mapped[datetime | None]


# ---- certificates

class Certificate(Base):
    """Issued once the event is over, from what the records say. The code on it lets anyone check it."""

    __tablename__ = "certificates"
    __table_args__ = (Index("uq_certificates_one_each", "event_id", "user_id", "kind", unique=True),)
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    user_id: Mapped[int] = _user(index=True)
    kind: Mapped[str]  # volunteer | committee | taking_part | winner
    detail: Mapped[str] = mapped_column(default="")
    hours: Mapped[float] = mapped_column(default=0)
    code: Mapped[str] = mapped_column(unique=True)
    issued_by: Mapped[int | None] = _maybe_user()
    issued_at: Mapped[datetime] = mapped_column(server_default=func.now())
    cancelled_at: Mapped[datetime | None]
    cancelled_why: Mapped[str] = mapped_column(default="")
    user: Mapped[User] = relationship(foreign_keys=[user_id])
