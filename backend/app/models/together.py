"""What people do together at an event: photos, chat, alerts, help, cheers and squads."""
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, LargeBinary, func
from sqlalchemy.orm import Mapped, deferred, mapped_column, relationship

from ..core.db import Base
from .people import User

_event = lambda: mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
_user = lambda **k: mapped_column(ForeignKey("users.id", ondelete="CASCADE"), **k)


class Photo(Base):
    """Kept in the database because the host has no lasting disk. Pictures are shrunk before they are saved."""

    __tablename__ = "photos"
    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(unique=True)  # unguessable, so the address itself is the permission to look
    event_id: Mapped[int] = _event()
    user_id: Mapped[int] = _user()
    kind: Mapped[str]  # poster | album
    caption: Mapped[str] = mapped_column(default="")
    width: Mapped[int]
    height: Mapped[int]
    full: Mapped[bytes] = deferred(mapped_column(LargeBinary))
    thumb: Mapped[bytes] = deferred(mapped_column(LargeBinary))
    hidden: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()


class PhotoMark(Base):
    """One person's heart or report on a photo."""

    __tablename__ = "photo_marks"
    photo_id: Mapped[int] = mapped_column(ForeignKey("photos.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)
    kind: Mapped[str] = mapped_column(primary_key=True)  # love | report


class ChatMessage(Base):
    __tablename__ = "chat_messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    user_id: Mapped[int] = _user()
    text: Mapped[str]
    is_check: Mapped[bool] = mapped_column(default=False)  # "is everything going to plan?", answered with one tap
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()
    answers: Mapped[list["ChatAnswer"]] = relationship(cascade="all, delete-orphan")


class ChatAnswer(Base):
    __tablename__ = "chat_answers"
    message_id: Mapped[int] = mapped_column(ForeignKey("chat_messages.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)
    ok: Mapped[bool]
    user: Mapped[User] = relationship()


class EventAlert(Base):
    """A notice shown to everyone at the event until someone clears it."""

    __tablename__ = "event_alerts"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    kind: Mapped[str]  # delay | emergency | news
    title: Mapped[str]
    body: Mapped[str] = mapped_column(default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    cleared_at: Mapped[datetime | None]


class Helpline(Base):
    """A number to call. Without an event it belongs to the whole campus."""

    __tablename__ = "helplines"
    id: Mapped[int] = mapped_column(primary_key=True)
    institution_id: Mapped[int] = mapped_column(ForeignKey("institutions.id", ondelete="CASCADE"))
    event_id: Mapped[int | None] = _event()
    label: Mapped[str]
    phone: Mapped[str]


class Complaint(Base):
    __tablename__ = "complaints"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    # Empty when someone chose to stay anonymous: then nobody can look it up, not even us.
    user_id: Mapped[int | None] = _user()
    about: Mapped[str]
    text: Mapped[str]
    status: Mapped[str] = mapped_column(default="new")  # new | looking | sorted
    reply: Mapped[str] = mapped_column(default="")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User | None] = relationship()


class Cheer(Base):
    __tablename__ = "cheers"
    __table_args__ = (CheckConstraint("count between 1 and 50", name="count"),)
    run_item_id: Mapped[int] = mapped_column(ForeignKey("run_items.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)
    count: Mapped[int]


class Vibe(Base):
    """How the event felt, in one tap and an optional line for next year's team."""

    __tablename__ = "vibes"
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)
    vibe: Mapped[str]
    note: Mapped[str] = mapped_column(default="")


class Squad(Base):
    """A handful of people who'd rather not go alone."""

    __tablename__ = "squads"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    name: Mapped[str]
    meet: Mapped[str]
    size: Mapped[int] = mapped_column(default=5)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    members: Mapped[list["SquadMember"]] = relationship(cascade="all, delete-orphan", order_by="SquadMember.joined_at")


class SquadMember(Base):
    __tablename__ = "squad_members"
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)  # one squad per person per event
    squad_id: Mapped[int] = mapped_column(ForeignKey("squads.id", ondelete="CASCADE"), index=True)
    joined_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()
