"""Jobs that run on a clock. Each claims rows with SKIP LOCKED, so several servers can run it safely."""
import logging
import smtplib
import threading
from datetime import timedelta
from email.message import EmailMessage

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from .core.config import settings
from .core.db import SessionLocal, now
from .core.errors import AppError
from .core.history import TASK_DONE, move
from .models import Assignment, Event, Notification, Payment, Task, User
from .services import crew, recovery, tickets
from .services.notify import tell
from .services.push import push_out

log = logging.getLogger("cleo.worker")
NO_SHOW_AFTER = timedelta(minutes=10)
MAX_TRIES = 5


def expire_offers(db) -> int:
    rows = db.scalars(select(Assignment).where(
        Assignment.status == "offered", Assignment.offer_expires_at < now()).limit(50).with_for_update(skip_locked=True)).all()
    for a in rows:
        event_id = a.task.event_id
        move(db, "assignment", a, "expired", f"{a.user.name} didn't answer about “{a.task.title}”", actor_id=None, event_id=event_id)
        crew.sync_task_status(db, a.task, actor_id=None)
        tell(db, crew.organisers(db, db.get(Event, event_id)), f"{a.user.name} didn't answer about “{a.task.title}”",
             "Ask someone else.", link=f"/events/{event_id}/crew", event_id=event_id)
        recovery.after_answer(db, a, actor_id=None)
    return len(rows)


def free_unpaid_seats(db) -> int:
    done = 0
    late = select(Payment.event_id).where(Payment.status == "pending", Payment.holds_until < now())
    for e in db.scalars(select(Event).where(Event.id.in_(late)).limit(20).with_for_update(skip_locked=True)).all():
        done += tickets.release_late(db, e)
        tickets.promote(db, e)
    return done


def spot_no_shows(db) -> int:
    """Nobody has to notice an empty spot: 10 minutes without a check-in raises it."""
    rows = db.scalars(select(Assignment).join(Task).join(Event).where(
        Event.status == "live", Assignment.status == "accepted", Assignment.starts_at < now() - NO_SHOW_AFTER,
        Assignment.ends_at > now(), Task.criticality.in_(("high", "critical")), Task.status.not_in(TASK_DONE),
    ).limit(20)).all()
    for a in rows:
        try:
            with db.begin_nested():
                recovery.report(db, db.get(Event, a.task.event_id), {
                    "kind": "no_show", "assignment_id": a.id,
                    "title": f"{a.user.name} hasn't checked in for “{a.task.title}”",
                    "description": "Cleo noticed this 10 minutes after the start."}, actor_id=None, trusted=True)
        except (AppError, IntegrityError):
            continue  # someone reported or fixed it a moment ago
    return len(rows)


def escalate(db) -> int:
    rows = db.scalars(select(Notification).where(
        Notification.escalate_at < now(), Notification.escalated_at.is_(None), Notification.acked_at.is_(None))
        .limit(50).with_for_update(skip_locked=True)).all()
    for n in rows:
        n.escalated_at = now()
        # An answered offer counts as an acknowledgement.
        if n.link.startswith("/t/"):
            a = db.scalar(select(Assignment).where(Assignment.action_token == n.link.removeprefix("/t/")))
            if a is None or a.status != "offered":
                continue
        tell(db, [n.escalate_to], f"No answer yet from {db.get(User, n.user_id).name}", n.title, event_id=n.event_id,
             link=f"/events/{n.event_id}/crew" if n.event_id else "")
    return len(rows)


def deliver(db) -> int:
    """Email copies, with a growing wait between tries. The in-app message is already there either way."""
    rows = db.scalars(select(Notification).where(
        Notification.email_status == "queued", Notification.next_try_at <= now())
        .order_by(Notification.id).limit(20).with_for_update(skip_locked=True)).all()
    for n in rows:
        if not settings.smtp_host or n.read_at:
            n.email_status = "skipped"
            continue
        n.attempts += 1
        try:
            send_email(db.get(User, n.user_id).email, n)
            n.email_status = "sent"
        except (OSError, smtplib.SMTPException) as exc:
            log.warning("Email %s failed on try %s: %s", n.id, n.attempts, exc)
            n.email_status = "failed" if n.attempts >= MAX_TRIES else "queued"
            n.next_try_at = now() + timedelta(seconds=30 * 2**n.attempts)
    return len(rows)


def send_email(to: str, n: Notification) -> None:
    msg = EmailMessage()
    msg["Subject"], msg["From"], msg["To"] = n.title, settings.smtp_from, to
    msg.set_content(f"{n.title}\n\n{n.body}\n\n{settings.web_origin}{n.link}")
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
        server.starttls()
        if settings.smtp_user:
            server.login(settings.smtp_user, settings.smtp_password)
        server.send_message(msg)


def run_once() -> None:
    from .api import calendar, papers
    from .services import kit

    for job in (papers.chase, calendar.remind, kit.chase, expire_offers, free_unpaid_seats, spot_no_shows, escalate, push_out, deliver):
        with SessionLocal() as db:
            try:
                job(db)
                db.commit()
            except Exception:  # one broken job must not stop the others
                log.exception("Job %s failed", job.__name__)
    if settings.demo_mode:
        from .seed import refresh_if_stale

        refresh_if_stale()


def start() -> threading.Event:
    stop = threading.Event()

    def loop():
        while not stop.wait(5):
            try:
                run_once()
            except Exception:
                log.exception("Worker round failed")

    threading.Thread(target=loop, daemon=True, name="cleo-worker").start()
    return stop
