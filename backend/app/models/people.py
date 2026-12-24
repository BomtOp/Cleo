"""Identity, clubs and committees."""
from datetime import date, datetime

from sqlalchemy import ARRAY, CheckConstraint, ForeignKey, Index, LargeBinary, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, TSTZRANGE, ExcludeConstraint, Range
from sqlalchemy.orm import Mapped, deferred, mapped_column, relationship

from ..core.db import Base


class Institution(Base):
    __tablename__ = "institutions"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str]
    # Events bigger than this also need a campus administrator's approval.
    admin_approval_over: Mapped[int] = mapped_column(default=200)
    # What goes at the top of official letters.
    address: Mapped[str] = mapped_column(default="", server_default="")
    contact: Mapped[str] = mapped_column(default="", server_default="")
    logo: Mapped[bytes | None] = deferred(mapped_column(LargeBinary))


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("campus_role in ('student','faculty','admin')", name="campus_role"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    institution_id: Mapped[int] = mapped_column(ForeignKey("institutions.id"))
    name: Mapped[str]
    email: Mapped[str] = mapped_column(unique=True)
    password_hash: Mapped[str]
    campus_role: Mapped[str] = mapped_column(default="student")
    # Volunteer profile. shared_pool is opt-in: off means other clubs never see this person.
    bio: Mapped[str] = mapped_column(default="")
    interests: Mapped[list[str]] = mapped_column(ARRAY(String), default=list)
    opted_out: Mapped[list[str]] = mapped_column(ARRAY(String), default=list)
    shared_pool: Mapped[bool] = mapped_column(default=False)
    max_hours: Mapped[int] = mapped_column(default=8)
    look: Mapped[dict | None] = mapped_column(JSONB)  # their avatar; empty means Cleo draws one from the id
    handles: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")  # {"instagram": "name"}
    # Who they are on campus. Phone, email and roll number only show to people they work with.
    roll_no: Mapped[str] = mapped_column(default="", server_default="")
    department: Mapped[str] = mapped_column(default="", server_default="")
    study_year: Mapped[str] = mapped_column(default="", server_default="")
    phone: Mapped[str] = mapped_column(default="", server_default="")
    photo: Mapped[str] = mapped_column(default="", server_default="")  # the key of their photo
    feed_key: Mapped[str] = mapped_column(default="", server_default="")  # opens their calendar feed; a new one closes the old link
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    skills: Mapped[list["UserSkill"]] = relationship(foreign_keys="UserSkill.user_id", cascade="all, delete-orphan")
    availability: Mapped[list["Availability"]] = relationship(cascade="all, delete-orphan")


class LoginSession(Base):
    __tablename__ = "sessions"
    token_hash: Mapped[str] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime]


class Skill(Base):
    __tablename__ = "skills"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(unique=True)
    # Safety-relevant skills only count once an organiser has verified them.
    needs_verification: Mapped[bool] = mapped_column(default=False)


class UserSkill(Base):
    __tablename__ = "user_skills"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    skill_id: Mapped[int] = mapped_column(ForeignKey("skills.id"), primary_key=True)
    verified_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    skill: Mapped[Skill] = relationship()


class Availability(Base):
    __tablename__ = "availability"
    __table_args__ = (CheckConstraint("ends_at > starts_at", name="order"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]


class Club(Base):
    __tablename__ = "clubs"
    id: Mapped[int] = mapped_column(primary_key=True)
    institution_id: Mapped[int] = mapped_column(ForeignKey("institutions.id"))
    name: Mapped[str] = mapped_column(unique=True)
    tagline: Mapped[str] = mapped_column(default="")
    about: Mapped[str] = mapped_column(default="", server_default="")
    meets: Mapped[str] = mapped_column(default="", server_default="")  # "Tuesdays at 6, Tech room"
    colour: Mapped[str] = mapped_column(default="cyan")
    handles: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    memberships: Mapped[list["ClubMembership"]] = relationship(cascade="all, delete-orphan")


class Committee(Base):
    __tablename__ = "committees"
    id: Mapped[int] = mapped_column(primary_key=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), index=True)
    label: Mapped[str]
    starts_on: Mapped[date]
    ends_on: Mapped[date | None]
    is_current: Mapped[bool] = mapped_column(default=True)
    roles: Mapped[list["CommitteeRole"]] = relationship(cascade="all, delete-orphan")


class CommitteeRole(Base):
    """A position held by a person for one committee's tenure. successor_id is set at handover."""

    __tablename__ = "committee_roles"
    id: Mapped[int] = mapped_column(primary_key=True)
    committee_id: Mapped[int] = mapped_column(ForeignKey("committees.id", ondelete="CASCADE"), index=True)
    title: Mapped[str]
    responsibilities: Mapped[str] = mapped_column(default="")
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    successor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    department: Mapped[str] = mapped_column(default="", server_default="")
    reports_to_id: Mapped[int | None] = mapped_column(ForeignKey("committee_roles.id", ondelete="SET NULL"))


class ClubMembership(Base):
    __tablename__ = "club_memberships"
    __table_args__ = (
        UniqueConstraint("club_id", "user_id"),
        CheckConstraint("role in ('president','lead','member')", name="role"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(default="member")
    status: Mapped[str] = mapped_column(default="active")
    joined_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()


class ClubTask(Base):
    """Everyday club work that isn't tied to an event."""

    __tablename__ = "club_tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), index=True)
    title: Mapped[str]
    status: Mapped[str] = mapped_column(default="todo")
    assignee_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    due_at: Mapped[datetime | None]


class Announcement(Base):
    __tablename__ = "announcements"
    id: Mapped[int] = mapped_column(primary_key=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    title: Mapped[str]
    body: Mapped[str]
    needs_ack: Mapped[bool] = mapped_column(default=False)
    is_public: Mapped[bool] = mapped_column(default=False, server_default="false")  # shown to the whole campus
    event_id: Mapped[int | None] = mapped_column(ForeignKey("events.id", ondelete="SET NULL"))  # the event it's about
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class RecruitmentDrive(Base):
    __tablename__ = "recruitment_drives"
    id: Mapped[int] = mapped_column(primary_key=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), index=True)
    title: Mapped[str]
    description: Mapped[str] = mapped_column(default="")
    questions: Mapped[list[str]] = mapped_column(JSONB, default=list)
    closes_at: Mapped[datetime]
    is_open: Mapped[bool] = mapped_column(default=True)


class Application(Base):
    __tablename__ = "applications"
    __table_args__ = (
        UniqueConstraint("drive_id", "user_id"),
        ExcludeConstraint(
            ("interviewer_id", "="), ("interview_slot", "&&"),
            name="ex_applications_interviewer_free", using="gist", where="status = 'interview'",
        ),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    drive_id: Mapped[int] = mapped_column(ForeignKey("recruitment_drives.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    answers: Mapped[list[str]] = mapped_column(JSONB, default=list)
    status: Mapped[str] = mapped_column(default="applied")
    interviewer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    interview_slot: Mapped[Range[datetime] | None] = mapped_column(TSTZRANGE)
    notes: Mapped[str] = mapped_column(default="")
    user: Mapped[User] = relationship(foreign_keys=[user_id])


class Contact(Base):
    """Vendors and sponsors. Private to the club unless it chooses to share."""

    __tablename__ = "contacts"
    id: Mapped[int] = mapped_column(primary_key=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str]  # vendor | sponsor
    name: Mapped[str]
    reach: Mapped[str] = mapped_column(default="")
    notes: Mapped[str] = mapped_column(default="")
    shared: Mapped[bool] = mapped_column(default=False)


class CollabRequest(Base):
    __tablename__ = "collab_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    from_club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"))
    to_club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), index=True)
    event_id: Mapped[int | None] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"))
    kind: Mapped[str]  # cohost | volunteers | resource
    message: Mapped[str]
    status: Mapped[str] = mapped_column(default="open")
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Handover(Base):
    __tablename__ = "handovers"
    __table_args__ = (
        Index("uq_handovers_one_open", "club_id", unique=True, postgresql_where="status = 'open'"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"))
    incoming_president_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    label: Mapped[str]  # the incoming committee, e.g. "2027-28"
    status: Mapped[str] = mapped_column(default="open")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    completed_at: Mapped[datetime | None]
    items: Mapped[list["HandoverItem"]] = relationship(cascade="all, delete-orphan", order_by="HandoverItem.id")


class HandoverItem(Base):
    __tablename__ = "handover_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    handover_id: Mapped[int] = mapped_column(ForeignKey("handovers.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str]  # role | task | custody | contact | runbook | note
    title: Mapped[str]
    detail: Mapped[str] = mapped_column(default="")
    acknowledged_at: Mapped[datetime | None]
