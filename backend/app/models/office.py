"""The paperwork around an event: permission letters, files, the committee, the calendar and the final report."""
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, LargeBinary, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, deferred, mapped_column, relationship

from ..core.db import Base
from .people import User

_event = lambda: mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
_user = lambda **k: mapped_column(ForeignKey("users.id", ondelete="CASCADE"), **k)
_maybe_user = lambda: mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class Document(Base):
    """A file someone uploaded. What it belongs to decides who may open it."""

    __tablename__ = "documents"
    __table_args__ = (Index("ix_documents_owner", "owner_type", "owner_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    owner_type: Mapped[str]  # paper | expense | event
    owner_id: Mapped[int]
    kind: Mapped[str] = mapped_column(default="support")  # signed | support | receipt
    name: Mapped[str]
    mime: Mapped[str]
    size: Mapped[int]
    data: Mapped[bytes] = deferred(mapped_column(LargeBinary))
    uploaded_by: Mapped[int | None] = _maybe_user()
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Paper(Base):
    """An official letter asking for permission, and where it has got to."""

    __tablename__ = "papers"
    __table_args__ = (CheckConstraint("status in ('draft','submitted','under_review','approved','rejected','revision')", name="status"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    kind: Mapped[str]  # letter | noc
    authority: Mapped[str]  # principal | director | hod | administration | security | transport | facilities | other
    addressed_to: Mapped[str]
    title: Mapped[str]
    body: Mapped[str]
    status: Mapped[str] = mapped_column(default="draft")
    version: Mapped[int] = mapped_column(default=1)  # goes up each time it is sent
    needed_by: Mapped[datetime | None]
    owner_id: Mapped[int | None] = _maybe_user()  # the organiser responsible for getting it
    decider_id: Mapped[int | None] = _maybe_user()  # empty when the authority isn't on Cleo
    remarks: Mapped[str] = mapped_column(default="")
    submitted_at: Mapped[datetime | None]
    decided_at: Mapped[datetime | None]
    reminded_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    steps: Mapped[list["PaperStep"]] = relationship(cascade="all, delete-orphan", order_by="PaperStep.id")


class PaperStep(Base):
    """What happened to a letter, with the words as they stood then."""

    __tablename__ = "paper_steps"
    id: Mapped[int] = mapped_column(primary_key=True)
    paper_id: Mapped[int] = mapped_column(ForeignKey("papers.id", ondelete="CASCADE"), index=True)
    status: Mapped[str]
    version: Mapped[int]
    title: Mapped[str]
    body: Mapped[str]
    remarks: Mapped[str] = mapped_column(default="")
    by_id: Mapped[int | None] = _maybe_user()
    at: Mapped[datetime] = mapped_column(server_default=func.now())


class EventPost(Base):
    """One place on an event's organising committee."""

    __tablename__ = "event_posts"
    __table_args__ = (CheckConstraint("reports_to_id <> id", name="not_self"),
                      Index("uq_event_posts_once", "event_id", "user_id", "level", func.coalesce(text("team_id"), 0), unique=True))
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    level: Mapped[str]  # patron | faculty | head | co_head | secretary | dept_head | joint_head | team_lead | member | volunteer
    title: Mapped[str]
    team_id: Mapped[int | None] = mapped_column(ForeignKey("event_teams.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = _user(index=True)
    reports_to_id: Mapped[int | None] = mapped_column(ForeignKey("event_posts.id", ondelete="SET NULL"))
    responsibilities: Mapped[str] = mapped_column(default="")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()


class CalendarEntry(Base):
    """A date that isn't an event, a shift or a booking: a meeting, a rehearsal, an exam week, a holiday."""

    __tablename__ = "calendar_entries"
    __table_args__ = (CheckConstraint("ends_at > starts_at", name="order"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    institution_id: Mapped[int] = mapped_column(ForeignKey("institutions.id", ondelete="CASCADE"))
    club_id: Mapped[int | None] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), index=True)
    event_id: Mapped[int | None] = _event()
    team_id: Mapped[int | None] = mapped_column(ForeignKey("event_teams.id", ondelete="CASCADE"))
    kind: Mapped[str]  # meeting | rehearsal | academic | holiday | other
    title: Mapped[str]
    place: Mapped[str] = mapped_column(default="")
    resource_id: Mapped[int | None] = mapped_column(ForeignKey("resources.id", ondelete="SET NULL"))
    starts_at: Mapped[datetime] = mapped_column(index=True)
    ends_at: Mapped[datetime]
    created_by: Mapped[int | None] = _maybe_user()
    reminded_at: Mapped[datetime | None]


class EventReport(Base):
    """The final report. Figures come from the records; people write the words."""

    __tablename__ = "event_reports"
    __table_args__ = (CheckConstraint("status in ('draft','submitted','reviewed','approved')", name="status"),)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), primary_key=True)
    template: Mapped[str] = mapped_column(default="full")  # full | short | money
    status: Mapped[str] = mapped_column(default="draft")
    words: Mapped[dict] = mapped_column(JSONB, default=dict)
    version: Mapped[int] = mapped_column(default=1)
    remarks: Mapped[str] = mapped_column(default="")
    updated_by: Mapped[int | None] = _maybe_user()
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now())


class ReportVersion(Base):
    """A report as it was when it was sent in, figures included."""

    __tablename__ = "report_versions"
    __table_args__ = (UniqueConstraint("event_id", "version"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    version: Mapped[int]
    template: Mapped[str]
    data: Mapped[dict] = mapped_column(JSONB)
    by_id: Mapped[int | None] = _maybe_user()
    at: Mapped[datetime] = mapped_column(server_default=func.now())
