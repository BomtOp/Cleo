"""An event from idea to handover: how far each part has got, counted from the records."""
from sqlalchemy import func, select

from ..core.history import INCIDENT_CLOSED, TASK_DONE
from ..models import (
    Album, Approval, Assignment, Booking, BudgetLine, CalendarEntry, Certificate, Event, EventPost, EventReport, EventTeam, Expense, GuestCare, Incident, Paper, Permission, Photo, Review, RunItem, Runbook, Speaker, SponsorDeliverable, Task)


def _count(db, model, *where) -> int:
    return db.scalar(select(func.count()).select_from(model).where(*where)) or 0


def _many(n: int, one: str) -> str:
    return f"{n} {one}{'' if n == 1 else 's'}"


def steps(db, e: Event) -> list[dict]:
    """Each step in the order the work happens. `state` is ok (done), time (still going) or todo (not started)."""
    n = lambda model, *where: _count(db, model, model.event_id == e.id, *where)
    out: list[dict] = []

    def add(name: str, done: int, of: int, note: str, page: str) -> None:
        out.append({"name": name, "state": "todo" if not of else "ok" if done >= of else "time", "note": note, "page": page})

    over = e.status in ("wrap_up", "closed")
    add("The idea", 1, 1, e.objectives or e.summary or "No goal written yet", "")
    papers, yes = n(Paper) + n(Permission), n(Paper, Paper.status == "approved") + n(Permission, Permission.status == "granted")
    add("Letters and permissions", yes, papers, f"{yes} of {papers} approved" if papers else "None asked for", "permissions")
    latest = Approval.round == select(func.max(Approval.round)).where(Approval.event_id == e.id).scalar_subquery()  # sent again after a no, it starts a new round
    asked, said = n(Approval, latest), n(Approval, latest, Approval.status == "approved")
    add("Approval", 1 if e.status in ("approved", "live", "wrap_up", "closed") else 0, 1 if asked or e.status != "draft" else 0, f"{said} of {asked} said yes" if asked else "Not sent yet", "team")
    teams = n(EventTeam)
    heads = db.scalar(select(func.count(func.distinct(EventPost.team_id))).where(EventPost.event_id == e.id, EventPost.level == "dept_head")) or 0
    add("Heads and committee", heads, teams, f"{heads} of {teams} departments have a head" if teams else "No departments yet", "committee")
    needed = db.scalar(select(func.coalesce(func.sum(Task.people_needed), 0)).where(Task.event_id == e.id, Task.kind == "task", Task.status.not_in(("cancelled", "waived"))))
    filled = db.scalar(select(func.count()).select_from(Assignment).join(Task).where(Task.event_id == e.id, Task.status.not_in(("cancelled", "waived")), Assignment.status.in_(("accepted", "active", "completed"))))
    add("Volunteers", filled, needed, f"{filled} of {needed} places filled" if needed else "No jobs yet", "crew")
    on = n(RunItem) + n(CalendarEntry)
    add("Calendar and programme", on, on, f"{_many(on, 'thing')} on it" if on else "Nothing on it yet", "calendar")
    booked, asks = n(Booking, Booking.status == "confirmed"), n(Booking, Booking.status.in_(("confirmed", "requested")))
    add("Venue and equipment", booked, asks, f"{booked} of {asks} booked" if asks else "Nothing booked", "resources")
    lines, bills = n(BudgetLine), n(Expense, Expense.status == "waiting")
    add("Budget", lines - bills if bills else lines, lines, f"{_many(lines, 'line')}, {_many(bills, 'bill')} waiting" if lines else "No budget yet", "money")
    promised, kept = n(SponsorDeliverable), n(SponsorDeliverable, SponsorDeliverable.done_at.is_not(None))
    add("Sponsors", kept, promised, f"{kept} of {promised} promises kept" if promised else "None agreed", "sponsors")
    guests = n(Speaker)
    answered = db.scalar(select(func.count()).select_from(GuestCare).join(Speaker, Speaker.id == GuestCare.speaker_id).where(Speaker.event_id == e.id, GuestCare.answer.in_(("yes", "no"))))
    add("Guests", answered, guests, f"{answered} of {guests} have answered" if guests else "None added", "hospitality")
    jobs, did = n(Task, Task.kind == "task", Task.status != "cancelled"), n(Task, Task.kind == "task", Task.status.in_(TASK_DONE), Task.status != "cancelled")
    trouble = n(Incident, Incident.status.not_in(INCIDENT_CLOSED))
    add("On the day", did - trouble if trouble else did, jobs if e.status in ("live", "wrap_up", "closed") else 0, f"{did} of {jobs} jobs done, {_many(trouble, 'open problem')}", "incidents" if trouble else "plan")
    photos, waiting = n(Photo, Photo.kind == "album"), n(Photo, Photo.kind == "album", Photo.state == "waiting")
    add("Photos", photos - waiting, photos, f"{photos} added, {waiting} waiting, {_many(n(Album), 'album')}" if photos else "None yet", "album")
    reviews = n(Review)
    add("Feedback", reviews, reviews, _many(reviews, 'review') if reviews else "Opens when it's over", "reviews")
    given = n(Certificate, Certificate.cancelled_at.is_(None))
    add("Certificates", given, given, f"{given} given" if given else "Open when it's over", "certificates")
    report = db.get(EventReport, e.id)
    add("Final report", 1 if report and report.status == "approved" else 0, 1 if report else 0, {"draft": "Being written", "submitted": "Sent in", "reviewed": "Read by faculty", "approved": "Approved"}[report.status] if report else "Not started", "final-report")
    books = _count(db, Runbook, Runbook.source_event_id == e.id)
    add("Archive", 1 if e.status == "closed" else 0, 1 if over else 0, ("Closed, and kept" if e.status == "closed" else "Still open") + (". Saved as a runbook" if books else ""), "notes")
    return out
