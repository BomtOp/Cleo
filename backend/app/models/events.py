"""Events, tasks, dependencies, assignments, resources and registrations."""
from datetime import datetime

from sqlalchemy import ARRAY, CheckConstraint, ForeignKey, Index, String, UniqueConstraint, func, literal_column
from sqlalchemy.dialects.postgresql import JSONB, ExcludeConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..core.db import Base
from .people import Skill, User

PERIOD = literal_column("tstzrange(starts_at, ends_at)")


class Event(Base):
    __tablename__ = "events"
    __table_args__ = (CheckConstraint("ends_at > starts_at", name="order"), CheckConstraint("price >= 0", name="price"))
    id: Mapped[int] = mapped_column(primary_key=True)
    institution_id: Mapped[int] = mapped_column(ForeignKey("institutions.id"))
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id"), index=True)
    name: Mapped[str]
    slug: Mapped[str] = mapped_column(unique=True)
    summary: Mapped[str] = mapped_column(default="")
    status: Mapped[str] = mapped_column(default="draft")
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]
    capacity: Mapped[int] = mapped_column(default=100)
    walk_ins: Mapped[int] = mapped_column(default=0, server_default="0")  # let in at the door without a ticket
    registration_open: Mapped[bool] = mapped_column(default=True)
    # Bumped on every change to tasks or dependencies. A recovery plan built on an older graph is stale.
    graph_version: Mapped[int] = mapped_column(default=1)
    lessons: Mapped[str] = mapped_column(default="")
    objectives: Mapped[str] = mapped_column(default="", server_default="")
    previous_id: Mapped[int | None] = mapped_column(ForeignKey("events.id", ondelete="SET NULL"))  # last year's edition
    bring: Mapped[list[str]] = mapped_column(ARRAY(String), default=list, server_default="{}")  # what to carry
    poster: Mapped[str] = mapped_column(default="", server_default="")  # the key of its photo
    price: Mapped[int] = mapped_column(default=0, server_default="0")  # whole rupees; 0 is free
    ideas_open: Mapped[bool] = mapped_column(default=False, server_default="false")  # the suggestion box
    check_photos: Mapped[bool] = mapped_column(default=False, server_default="false")  # photos wait for a yes before others see them
    ideas_prompt: Mapped[str] = mapped_column(default="", server_default="")
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class EventClub(Base):
    __tablename__ = "event_clubs"
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), primary_key=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), primary_key=True)
    can_edit: Mapped[bool] = mapped_column(default=False)
    status: Mapped[str] = mapped_column(default="active")  # active | revoked


class EventMember(Base):
    __tablename__ = "event_members"
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    role: Mapped[str] = mapped_column(default="organiser")  # lead | organiser
    # Delegated authority: an organiser who may approve recoveries until this time.
    can_approve_until: Mapped[datetime | None]
    user: Mapped[User] = relationship()


class EventTeam(Base):
    __tablename__ = "event_teams"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    name: Mapped[str]
    lead_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    # What this department looks after for the whole event. Its head can then manage that part.
    looks_after: Mapped[str] = mapped_column(default="", server_default="")  # photos | guests | sponsors | money | kit


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (
        CheckConstraint("ends_at > starts_at", name="order"),
        CheckConstraint("people_needed >= 0", name="people"),
        CheckConstraint("criticality in ('low','normal','high','critical')", name="criticality"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    team_id: Mapped[int | None] = mapped_column(ForeignKey("event_teams.id", ondelete="SET NULL"))
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    title: Mapped[str]
    description: Mapped[str] = mapped_column(default="")
    kind: Mapped[str] = mapped_column(default="task")  # task | milestone
    status: Mapped[str] = mapped_column(default="ready")
    criticality: Mapped[str] = mapped_column(default="normal")
    skill_id: Mapped[int | None] = mapped_column(ForeignKey("skills.id"))
    people_needed: Mapped[int] = mapped_column(default=1)
    is_micro: Mapped[bool] = mapped_column(default=False)  # small job anyone eligible can pick up
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]
    completed_at: Mapped[datetime | None]
    blocked_reason: Mapped[str] = mapped_column(default="")
    version: Mapped[int] = mapped_column(default=1)  # optimistic check for edits and offline sync
    skill: Mapped[Skill | None] = relationship()
    team: Mapped[EventTeam | None] = relationship()


class TaskDependency(Base):
    """task_id can't start until depends_on_id is done (hard), or prefers it done (soft)."""

    __tablename__ = "task_dependencies"
    __table_args__ = (
        CheckConstraint("task_id <> depends_on_id", name="no_self"),
        CheckConstraint("kind in ('hard','soft')", name="kind"),
    )
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True)
    depends_on_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True)
    kind: Mapped[str] = mapped_column(default="hard")


class Assignment(Base):
    """Who is on a task. An offer holds the person's time, so two organisers can't both ask them."""

    __tablename__ = "assignments"
    __table_args__ = (
        ExcludeConstraint(
            ("user_id", "="), (PERIOD, "&&"),
            name="ex_assignments_no_overlap", using="gist",
            where="status in ('offered','accepted','active')",
        ),
        Index(
            "uq_assignments_live_per_task", "task_id", "user_id", unique=True,
            postgresql_where="status in ('proposed','offered','accepted','active')",
        ),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    status: Mapped[str] = mapped_column(default="proposed")
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]
    offer_expires_at: Mapped[datetime | None]
    checked_in_at: Mapped[datetime | None]
    # Lets someone answer from a link in WhatsApp without an account session.
    action_token: Mapped[str] = mapped_column(unique=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()
    task: Mapped[Task] = relationship()


class SwapRequest(Base):
    __tablename__ = "swap_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    assignment_id: Mapped[int] = mapped_column(ForeignKey("assignments.id", ondelete="CASCADE"), index=True)
    to_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    reason: Mapped[str] = mapped_column(default="")
    status: Mapped[str] = mapped_column(default="asked")  # asked | agreed | approved | declined | rejected | stale
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    assignment: Mapped[Assignment] = relationship()


class Resource(Base):
    """A venue or a piece of equipment. Both are 'one thing, booked for an interval',
    so they share one bookings table and one overlap constraint."""

    __tablename__ = "resources"
    id: Mapped[int] = mapped_column(primary_key=True)
    institution_id: Mapped[int] = mapped_column(ForeignKey("institutions.id"))
    owner_club_id: Mapped[int | None] = mapped_column(ForeignKey("clubs.id"))  # null = campus-owned
    kind: Mapped[str]  # venue | equipment
    category: Mapped[str]  # things in the same category can stand in for each other
    name: Mapped[str]
    capacity: Mapped[int | None]
    location: Mapped[str] = mapped_column(default="")
    status: Mapped[str] = mapped_column(default="ok")  # ok | out_of_service
    condition: Mapped[str] = mapped_column(default="good", server_default="good")  # new | good | worn | damaged | missing | repair
    serial: Mapped[str] = mapped_column(default="", server_default="")
    value: Mapped[int] = mapped_column(default=0, server_default="0")  # whole rupees, to replace it
    check_every: Mapped[int] = mapped_column(default=0, server_default="0")  # days between check-ups, 0 for never
    checked_at: Mapped[datetime | None]


class Booking(Base):
    __tablename__ = "bookings"
    __table_args__ = (
        CheckConstraint("ends_at > starts_at", name="order"),
        ExcludeConstraint(
            ("resource_id", "="), (PERIOD, "&&"),
            name="ex_bookings_no_overlap", using="gist", where="status = 'confirmed'",
        ),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    resource_id: Mapped[int] = mapped_column(ForeignKey("resources.id"), index=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    task_id: Mapped[int | None] = mapped_column(ForeignKey("tasks.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(default="confirmed")  # requested | confirmed | rejected | cancelled
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]
    requested_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    resource: Mapped[Resource] = relationship()


class Custody(Base):
    """Who physically holds a piece of equipment."""

    __tablename__ = "custody"
    __table_args__ = (
        Index("uq_custody_one_holder", "resource_id", unique=True, postgresql_where="returned_at is null"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    resource_id: Mapped[int] = mapped_column(ForeignKey("resources.id", ondelete="CASCADE"))
    holder_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    taken_at: Mapped[datetime] = mapped_column(server_default=func.now())
    due_at: Mapped[datetime]
    returned_at: Mapped[datetime | None]
    condition_note: Mapped[str] = mapped_column(default="")
    event_id: Mapped[int | None] = mapped_column(ForeignKey("events.id", ondelete="SET NULL"))
    reminded_at: Mapped[datetime | None]


class RunItem(Base):
    """One line of the run-of-show."""

    __tablename__ = "run_items"
    __table_args__ = (CheckConstraint("ends_at > starts_at", name="order"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    title: Mapped[str]
    speaker: Mapped[str] = mapped_column(default="")
    resource_id: Mapped[int | None] = mapped_column(ForeignKey("resources.id"))
    task_id: Mapped[int | None] = mapped_column(ForeignKey("tasks.id", ondelete="SET NULL"))  # must be done first
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]
    status: Mapped[str] = mapped_column(default="scheduled")  # scheduled | live | done | cancelled


class Zone(Base):
    """A box on the hand-drawn venue map. Crowd numbers are typed in by people, never sensed."""

    __tablename__ = "zones"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    name: Mapped[str]
    kind: Mapped[str] = mapped_column(default="stage")
    x: Mapped[int]
    y: Mapped[int]
    w: Mapped[int]
    h: Mapped[int]
    resource_id: Mapped[int | None] = mapped_column(ForeignKey("resources.id"))
    crowd_capacity: Mapped[int | None]
    crowd_count: Mapped[int | None]
    crowd_reported_at: Mapped[datetime | None]
    crowd_reported_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))


class Registration(Base):
    __tablename__ = "registrations"
    __table_args__ = (UniqueConstraint("event_id", "user_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    status: Mapped[str] = mapped_column(default="confirmed")  # confirmed | held (being paid for) | waitlisted | cancelled
    ticket_code: Mapped[str] = mapped_column(unique=True)
    checked_in_at: Mapped[datetime | None]
    share_id: Mapped[int | None] = mapped_column(ForeignKey("share_links.id", ondelete="SET NULL"))  # whose link they came through
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()


class Risk(Base):
    __tablename__ = "risks"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    title: Mapped[str]
    likelihood: Mapped[int]  # 1-5
    impact: Mapped[int]  # 1-5
    fallback: Mapped[str] = mapped_column(default="")
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(default="open")  # open | happened | closed


class BudgetLine(Base):
    __tablename__ = "budget_lines"
    __table_args__ = (CheckConstraint("planned >= 0 and actual >= 0", name="positive"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str]  # income | expense
    label: Mapped[str]
    planned: Mapped[int] = mapped_column(default=0)  # whole rupees
    actual: Mapped[int] = mapped_column(default=0)
    contact_id: Mapped[int | None] = mapped_column(ForeignKey("contacts.id"))
    team_id: Mapped[int | None] = mapped_column(ForeignKey("event_teams.id", ondelete="SET NULL"))  # whose money it is
    category: Mapped[str] = mapped_column(default="other", server_default="other")


class SponsorDeliverable(Base):
    __tablename__ = "sponsor_deliverables"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    contact_id: Mapped[int] = mapped_column(ForeignKey("contacts.id"))
    title: Mapped[str]
    due_at: Mapped[datetime]
    done_at: Mapped[datetime | None]
    proof: Mapped[str] = mapped_column(default="", server_default="")  # what was done, or a link that shows it


class Runbook(Base):
    """A reusable plan. Task times are stored as minutes from the event's start."""

    __tablename__ = "runbooks"
    id: Mapped[int] = mapped_column(primary_key=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), index=True)
    source_event_id: Mapped[int | None] = mapped_column(ForeignKey("events.id", ondelete="SET NULL"))
    title: Mapped[str]
    content: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
