"""How an event reaches people and hears back: shared links, reviews, questions, ideas, speakers, permissions and payments."""
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..core.db import Base
from .events import Event, RunItem
from .people import User

_event = lambda: mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
_user = lambda **k: mapped_column(ForeignKey("users.id", ondelete="CASCADE"), **k)
_maybe_user = lambda: mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class ShareLink(Base):
    """One person's own link to an event, so they can see who came through it."""

    __tablename__ = "share_links"
    __table_args__ = (UniqueConstraint("event_id", "user_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    user_id: Mapped[int] = _user()
    code: Mapped[str] = mapped_column(unique=True)
    visits: Mapped[int] = mapped_column(default=0)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()


class Review(Base):
    __tablename__ = "reviews"
    __table_args__ = (UniqueConstraint("event_id", "user_id"), CheckConstraint("stars between 1 and 5", name="stars"))
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    user_id: Mapped[int] = _user()
    stars: Mapped[int]
    text: Mapped[str] = mapped_column(default="")
    reply: Mapped[str] = mapped_column(default="")
    hidden: Mapped[bool] = mapped_column(default=False)
    checked: Mapped[bool] = mapped_column(default=False)  # the campus office read it and kept it, so reports can't hide it
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()


class ReviewReport(Base):
    __tablename__ = "review_reports"
    review_id: Mapped[int] = mapped_column(ForeignKey("reviews.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)


class Question(Base):
    """Something people ask about an event. Once an organiser answers it, Cleo can answer everyone after that."""

    __tablename__ = "questions"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    text: Mapped[str]
    answer: Mapped[str] = mapped_column(default="")
    answered_by: Mapped[int | None] = _maybe_user()
    answered_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class QuestionAsker(Base):
    """Who is waiting for the answer. The more people, the higher it sits on the organisers' list."""

    __tablename__ = "question_askers"
    question_id: Mapped[int] = mapped_column(ForeignKey("questions.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)


class Idea(Base):
    """A suggestion in an event's box."""

    __tablename__ = "ideas"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    user_id: Mapped[int] = _user()
    text: Mapped[str]
    status: Mapped[str] = mapped_column(default="open")  # open | planned | no
    reply: Mapped[str] = mapped_column(default="")
    hidden: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()


class IdeaVote(Base):
    """The key is the person and the idea together, so nobody can swipe twice."""

    __tablename__ = "idea_votes"
    idea_id: Mapped[int] = mapped_column(ForeignKey("ideas.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)
    up: Mapped[bool]
    reported: Mapped[bool] = mapped_column(default=False)


class Speaker(Base):
    """A chief guest, speaker or anyone else worth introducing."""

    __tablename__ = "speakers"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    kind: Mapped[str]  # chief_guest | speaker | performer | judge | host
    name: Mapped[str]
    designation: Mapped[str] = mapped_column(default="")
    organisation: Mapped[str] = mapped_column(default="")
    bio: Mapped[str] = mapped_column(default="")
    part: Mapped[str] = mapped_column(default="")  # what they do at this event
    links: Mapped[list[str]] = mapped_column(JSONB, default=list)
    photo: Mapped[str] = mapped_column(default="")
    # An organiser opened the links and they are the right person. Changing the name or links clears it.
    checked_by: Mapped[int | None] = _maybe_user()
    sessions: Mapped[list[RunItem]] = relationship(secondary="speaker_sessions", order_by=RunItem.starts_at)


class SpeakerSession(Base):
    __tablename__ = "speaker_sessions"
    speaker_id: Mapped[int] = mapped_column(ForeignKey("speakers.id", ondelete="CASCADE"), primary_key=True)
    run_item_id: Mapped[int] = mapped_column(ForeignKey("run_items.id", ondelete="CASCADE"), primary_key=True)


class Permission(Base):
    """Something the team needs a yes for that isn't the event's own approval or a booking."""

    __tablename__ = "permissions"
    __table_args__ = (CheckConstraint("status in ('waiting','granted','denied')", name="status"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    title: Mapped[str]
    detail: Mapped[str] = mapped_column(default="")
    holder: Mapped[str]  # who it's for: a person or a team
    # Someone on Cleo decides it themselves. For anyone else an organiser writes down what they said.
    decider_id: Mapped[int | None] = _maybe_user()
    decider: Mapped[str]
    status: Mapped[str] = mapped_column(default="waiting")
    reason: Mapped[str] = mapped_column(default="")
    needed_by: Mapped[datetime | None]
    asked_by: Mapped[int | None] = _maybe_user()
    asked_at: Mapped[datetime] = mapped_column(server_default=func.now())
    nudged_at: Mapped[datetime | None]
    decided_by: Mapped[int | None] = _maybe_user()
    decided_at: Mapped[datetime | None]


class Extra(Base):
    """Something else an event sells: a lunch pass, a T-shirt."""

    __tablename__ = "extras"
    __table_args__ = (CheckConstraint("price > 0", name="price"), CheckConstraint("stock >= 0", name="stock"))
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    name: Mapped[str]
    price: Mapped[int]  # whole rupees
    stock: Mapped[int]  # how many exist in total, sold or not
    on_sale: Mapped[bool] = mapped_column(default=True)


class Payment(Base):
    """One thing someone is paying for. The amount is fixed when they start, whatever happens to the price later."""

    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint("amount > 0", name="amount"),
        CheckConstraint("status in ('pending','paid','expired','refunded')", name="status"),
        # A ticket can be waiting for payment or paid once, never twice.
        Index("uq_payments_one_per_ticket", "registration_id", unique=True, postgresql_where="status in ('pending','paid')"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String, unique=True)  # printed on the receipt
    event_id: Mapped[int] = _event()
    user_id: Mapped[int] = _user(index=True)
    registration_id: Mapped[int | None] = mapped_column(ForeignKey("registrations.id", ondelete="CASCADE"))
    extra_id: Mapped[int | None] = mapped_column(ForeignKey("extras.id", ondelete="SET NULL"), index=True)
    label: Mapped[str]
    amount: Mapped[int]  # whole rupees
    status: Mapped[str] = mapped_column(default="pending")
    method: Mapped[str] = mapped_column(default="")  # upi | card | netbanking | wallet
    reference: Mapped[str] = mapped_column(default="")  # the payment company's own id
    problem: Mapped[str] = mapped_column(default="")  # why the last try failed
    holds_until: Mapped[datetime]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    paid_at: Mapped[datetime | None]
    refunded_at: Mapped[datetime | None]
    handed_over_at: Mapped[datetime | None]
    user: Mapped[User] = relationship()
    event: Mapped[Event] = relationship()
