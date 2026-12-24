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
    event_id: Mapped[int | None] = _event()  # empty for a person's own photo
    user_id: Mapped[int] = _user()
    kind: Mapped[str]  # poster | album | speaker | person
    caption: Mapped[str] = mapped_column(default="")
    width: Mapped[int]
    height: Mapped[int]
    full: Mapped[bytes] = deferred(mapped_column(LargeBinary))
    thumb: Mapped[bytes] = deferred(mapped_column(LargeBinary))
    hidden: Mapped[bool] = mapped_column(default=False)
    album_id: Mapped[int | None] = mapped_column(ForeignKey("albums.id", ondelete="SET NULL"), index=True)
    category: Mapped[str] = mapped_column(default="other", server_default="other")
    state: Mapped[str] = mapped_column(default="approved", server_default="approved")  # waiting | approved | rejected
    featured: Mapped[bool] = mapped_column(default=False, server_default="false")
    agreed: Mapped[bool] = mapped_column(default=False, server_default="false")  # the people in it said yes to it being public
    credit: Mapped[str] = mapped_column(default="", server_default="")  # who took it, if not the person who added it
    clip: Mapped[bytes | None] = deferred(mapped_column(LargeBinary))  # a short video; the picture is then its cover
    clip_type: Mapped[str] = mapped_column(default="", server_default="")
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
    audience: Mapped[str] = mapped_column(default="everyone")  # everyone | checked_in | crew | organisers | team:<name>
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


class AlertReceipt(Base):
    """Tracks who received a targeted alert and whether they acknowledged it."""

    __tablename__ = "alert_receipts"
    alert_id: Mapped[int] = mapped_column(ForeignKey("event_alerts.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)
    acked_at: Mapped[datetime | None]
    pinged_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()


class PushSubscription(Base):
    """A browser Web Push subscription so alerts reach people even when Cleo is closed."""

    __tablename__ = "push_subscriptions"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = _user(index=True)
    endpoint: Mapped[str] = mapped_column(unique=True)
    p256dh: Mapped[str]
    auth: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class PushKey(Base):
    """The one key pair this copy of Cleo signs its pushes with. Made the first time it's needed."""

    __tablename__ = "push_keys"
    __table_args__ = (CheckConstraint("id = 1", name="only_one"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    public: Mapped[str]
    private: Mapped[str]


class LiveQuestion(Base):
    """An audience question during a live session or speaker talk."""

    __tablename__ = "live_questions"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    speaker_id: Mapped[int | None] = mapped_column(ForeignKey("speakers.id", ondelete="SET NULL"), index=True)
    user_id: Mapped[int] = _user()
    text: Mapped[str]
    status: Mapped[str] = mapped_column(default="open")  # open | live | answered
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()
    votes: Mapped[list["LiveQuestionVote"]] = relationship(cascade="all, delete-orphan")


class LiveQuestionVote(Base):
    __tablename__ = "live_question_votes"
    question_id: Mapped[int] = mapped_column(ForeignKey("live_questions.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)


class LivePoll(Base):
    """A quick live audience poll during an event."""

    __tablename__ = "live_polls"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    question: Mapped[str]
    options_json: Mapped[str]  # JSON-encoded list[str]
    closed_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    votes: Mapped[list["LivePollVote"]] = relationship(cascade="all, delete-orphan")


class LivePollVote(Base):
    __tablename__ = "live_poll_votes"
    poll_id: Mapped[int] = mapped_column(ForeignKey("live_polls.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)
    option_index: Mapped[int]


class ShiftNote(Base):
    """A pinned handover note left on a post/task for the next shift."""

    __tablename__ = "shift_notes"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = _user()
    text: Mapped[str]
    urgent: Mapped[bool] = mapped_column(default=False)
    resolved_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()


class RadioTransmission(Base):
    """A walkie-talkie push-to-talk voice clip, quick code, or radio note on an event channel."""

    __tablename__ = "radio_transmissions"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    channel: Mapped[str] = mapped_column(default="all", index=True)
    user_id: Mapped[int] = _user()
    kind: Mapped[str] = mapped_column(default="voice")  # voice | code | text
    text: Mapped[str] = mapped_column(default="")
    priority: Mapped[bool] = mapped_column(default=False)
    mime_type: Mapped[str] = mapped_column(default="")
    duration_ms: Mapped[int] = mapped_column(default=0)
    audio: Mapped[bytes | None] = deferred(mapped_column(LargeBinary, nullable=True))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()


class RadioPresence(Base):
    """Who is currently tuned into a radio channel or active in a voice call."""

    __tablename__ = "radio_presence"
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)
    channel: Mapped[str] = mapped_column(default="all")
    in_call: Mapped[bool] = mapped_column(default=False)
    muted: Mapped[bool] = mapped_column(default=False)
    seen_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User] = relationship()


class RadioSignal(Base):
    """Ephemeral WebRTC signaling messages (SDP offer/answer and ICE candidates) for instant team voice calls."""

    __tablename__ = "radio_signals"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = _event()
    channel: Mapped[str] = mapped_column(index=True)
    from_user_id: Mapped[int] = _user()
    to_user_id: Mapped[int] = _user(index=True)
    kind: Mapped[str]  # offer | answer | ice
    payload: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class SessionBookmark(Base):
    """An attendee's starred session on an event's timetable (My Schedule)."""

    __tablename__ = "session_bookmarks"
    run_item_id: Mapped[int] = mapped_column(ForeignKey("run_items.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = _user(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


