"""The recovery engine: incident -> impact -> options -> human approval -> safe commit.

Rules it lives by:
- Working out options never changes the event. Only `approve` does.
- `approve` checks that everything the option relied on is still true. If not, the option is
  marked stale and fresh ones are drawn up; an outdated plan is never applied.
- People are asked, not assigned. An incident is resolved only when they say yes.
"""
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..core.db import now
from ..core.errors import AppError, conflict, invalid
from ..core.history import ASSIGNMENT_ON, INCIDENT_CLOSED, TASK_DONE, move, record
from ..engine import schedule
from ..engine.graph import blast_radius
from ..engine.matching import Slot
from ..models import (
    Assignment,
    Booking,
    Event,
    Incident,
    IncidentImpact,
    RecoveryAction,
    RecoveryPlan,
    Registration,
    Resource,
    RunItem,
    Task,
)
from . import alerts, bookings, crew, planning
from .notify import tell

KINDS = ("no_show", "equipment_down", "venue_closed", "speaker_delay", "gate_overflow", "other")
RECOVERY_OFFER_MINUTES = 10


def cause_of(incident: Incident) -> str:
    return f"incident:{incident.id}"


# ---------------------------------------------------------------- reporting

def report(db: Session, event: Event, data: dict, *, actor_id: int | None, trusted: bool,
           simulation: bool = False) -> Incident:
    """Anyone on the crew can report. Only an organiser's word (or a clear missed check-in) takes effect
    straight away; other reports wait to be confirmed, so a false alarm can't disrupt the event."""
    kind = data["kind"]
    target = {"no_show": "assignment_id", "equipment_down": "resource_id", "venue_closed": "resource_id",
              "speaker_delay": "run_item_id", "gate_overflow": "task_id", "other": "task_id"}[kind]
    if kind != "other" and not data.get(target):
        raise invalid("Say what the problem is about.")
    _check_target(db, event, data, target)
    if not trusted:
        recent = db.scalar(select(func.count()).select_from(Incident).where(
            Incident.reporter_id == actor_id, Incident.created_at > now() - timedelta(minutes=10)))
        if recent >= 5:
            raise AppError(429, "slow_down", "That's a lot of reports in 10 minutes. Call an organiser instead.")
    planning.lock_event(db, event)
    first = db.scalar(select(Incident).where(
        Incident.event_id == event.id, Incident.kind == kind, Incident.status.not_in(INCIDENT_CLOSED),
        getattr(Incident, target) == data[target])) if data.get(target) else None
    incident = Incident(event_id=event.id, reporter_id=actor_id, is_simulation=simulation, status="reported",
                        **{k: v for k, v in data.items() if v is not None})
    if first:
        incident.status, incident.duplicate_of = "duplicate", first.id
    db.add(incident)
    db.flush()
    record(db, "incident", incident, f"{'Reported again' if first else 'Problem reported'}: {incident.title}",
           actor_id=actor_id, event_id=event.id, cause=cause_of(first or incident))
    if first:
        return incident
    if trusted:
        confirm(db, event, incident, actor_id=actor_id)
    else:
        tell(db, crew.organisers(db, event), f"Check this: {incident.title}", incident.description,
             link=f"/events/{event.id}/incidents/{incident.id}", event_id=event.id, needs_ack=True)
    return incident


def _check_target(db: Session, event: Event, data: dict, target: str) -> None:
    """A report can only point at things that belong to this event."""
    value = data.get(target)
    if value is None:
        return
    if target == "assignment_id":
        a = db.get(Assignment, value)
        ok = a is not None and a.task.event_id == event.id
        if ok:
            data["task_id"] = a.task_id
            if a.status not in ASSIGNMENT_ON:
                raise conflict("not_expected", f"{a.user.name} isn't expected on that task right now.")
    elif target == "task_id":
        t = db.get(Task, value)
        ok = t is not None and t.event_id == event.id
    elif target == "run_item_id":
        r = db.get(RunItem, value)
        ok = r is not None and r.event_id == event.id
        data["delay_minutes"] = max(5, min(data.get("delay_minutes") or 30, 240))
    else:
        ok = db.scalar(select(Booking.id).where(
            Booking.event_id == event.id, Booking.resource_id == value, Booking.status == "confirmed").limit(1))
    if not ok:
        raise invalid("That isn't part of this event.")


def confirm(db: Session, event: Event, incident: Incident, *, actor_id: int | None) -> None:
    """The report is real: apply its direct effect, then look for ways out."""
    cause = cause_of(incident)
    move(db, "incident", incident, "triaged", f"Confirmed: {incident.title}", actor_id=actor_id,
         event_id=event.id, cause=cause)
    incident.owner_id = incident.owner_id or actor_id
    if incident.kind == "no_show":
        a = db.get(Assignment, incident.assignment_id)
        if a.status in ASSIGNMENT_ON:
            move(db, "assignment", a, "no_show", f"{a.user.name} didn't turn up for “{a.task.title}”",
                 actor_id=actor_id, event_id=event.id, cause=cause)
            crew.sync_task_status(db, a.task, actor_id=actor_id, cause=cause)
    elif incident.kind in ("equipment_down", "venue_closed"):
        resource = db.get(Resource, incident.resource_id)
        resource.status = "out_of_service"
        _warn_other_events(db, event, resource, incident)
    elif incident.kind == "other" and incident.task_id:
        task = db.get(Task, incident.task_id)
        if task.status not in (*TASK_DONE, "blocked"):
            move(db, "task", task, "blocked", f"“{task.title}” is blocked: {incident.title}", actor_id=actor_id,
                 event_id=event.id, cause=cause)
            task.blocked_reason = incident.title
    db.flush()
    analyse(db, event, incident, actor_id=actor_id)


def _warn_other_events(db: Session, event: Event, resource: Resource, incident: Incident) -> None:
    others = db.scalars(select(Event).join(Booking, Booking.event_id == Event.id).where(
        Booking.resource_id == resource.id, Booking.status == "confirmed", Booking.ends_at > now(),
        Event.id != event.id).distinct())
    for other in others:
        tell(db, crew.organisers(db, other), f"{resource.name} is out of service",
             f"You have it booked for {other.name}. You'll need another one.",
             link=f"/events/{other.id}/resources", event_id=other.id, needs_ack=True)


# ---------------------------------------------------------------- impact

def _failures(db: Session, event: Event, incident: Incident) -> dict[int, timedelta | None]:
    """Which tasks the incident hits directly, and how late each will be (None = no idea)."""
    if incident.kind == "no_show":
        task = db.get(Task, incident.task_id)
        yes, _ = crew.staffing(db, task)
        if yes == 0:
            return {task.id: None}
        # Fewer hands, same work: with 2 of 3 people it takes 3/2 as long.
        length = task.ends_at - task.starts_at
        return {task.id: length * (task.people_needed / yes - 1)}
    if incident.kind in ("equipment_down", "venue_closed"):
        hit = set(db.scalars(select(Booking.task_id).where(
            Booking.event_id == event.id, Booking.resource_id == incident.resource_id,
            Booking.status == "confirmed", Booking.ends_at > now(), Booking.task_id.is_not(None))))
        return {task_id: None for task_id in hit}
    if incident.task_id:
        minutes = incident.delay_minutes or (15 if incident.kind == "gate_overflow" else None)
        return {incident.task_id: timedelta(minutes=minutes) if minutes else None}
    return {}


def analyse(db: Session, event: Event, incident: Incident, *, actor_id: int | None) -> None:
    """Recalculate impact and options. Safe to run again whenever something changes."""
    cause = cause_of(incident)
    for plan in incident.plans:
        if plan.status == "awaiting_approval":
            move(db, "recovery_plan", plan, "stale", f"Option out of date: {plan.title}", actor_id=actor_id,
                 event_id=event.id, cause=cause)
    incident.impacts.clear()
    db.flush()
    nodes, edges = planning.load_graph(db, event.id)
    impacts = blast_radius(nodes, edges, _failures(db, event, incident))
    incident.impacts = [IncidentImpact(task_id=i.task_id, effect=i.effect, path=i.path, reason=i.reason)
                        for i in impacts.values()]
    hit = {i.effect for i in impacts.values()}
    critical = {n.id for n in nodes if n.criticality == "critical"}
    if any(i.effect == "blocked" and i.task_id in critical for i in impacts.values()):
        incident.severity = "critical"
    elif "blocked" in hit:
        incident.severity = "high"

    options = OPTIONS[incident.kind](db, event, incident)
    for rank, option in enumerate(options, 1):
        plan = RecoveryPlan(
            rank=rank, title=option["title"], reasons=option["reasons"], tradeoffs=option.get("tradeoffs", []),
            snapshot={"graph": event.graph_version, **option.get("snapshot", {})},
            actions=[RecoveryAction(kind=k, params=p) for k, p in option["actions"]],
        )
        incident.plans.append(plan)
        db.flush()
        record(db, "recovery_plan", plan, f"Option {rank}: {plan.title}", actor_id=None, event_id=event.id, cause=cause)
    wanted = "recovery_proposed" if options else "escalated"
    if incident.status != wanted:
        move(db, "incident", incident, wanted,
             f"{len(options)} way{'s' if len(options) != 1 else ''} to fix: {incident.title}" if options
             else f"No safe fix found for: {incident.title}", actor_id=None, event_id=event.id, cause=cause)
    tell(db, crew.organisers(db, event),
         f"Pick a fix: {incident.title}" if options else f"Needs you: {incident.title}",
         f"{sum(i.effect != 'safe' for i in impacts.values())} tasks affected.",
         link=f"/events/{event.id}/incidents/{incident.id}", event_id=event.id, needs_ack=True)


# ---------------------------------------------------------------- options

def _people_snapshot(task: Task, user_ids: list[int], starts_at: datetime, freed: int | None = None) -> dict:
    return {"tasks": {str(task.id): task.version},
            "people": [{"user_id": u, "task_id": task.id, "starts_at": starts_at.isoformat(), "freed": freed}
                       for u in user_ids]}


def _delay_option(db: Session, event: Event, task: Task, minutes: int = 30) -> dict:
    nodes, edges = planning.load_graph(db, event.id)
    knock_on = [i for i in blast_radius(nodes, edges, {task.id: timedelta(minutes=minutes)}).values()
                if i.effect == "at_risk" and i.task_id != task.id]
    return {
        "title": f"Start “{task.title}” {minutes} min later",
        "reasons": ["Buys time to sort it out"],
        "tradeoffs": [f"{len(knock_on)} later tasks would run late" if knock_on else "Nothing else has to move"],
        "snapshot": {"tasks": {str(task.id): task.version}},
        "actions": [("delay_task", {"task_id": task.id, "minutes": minutes})],
    }


def _no_show_options(db: Session, event: Event, incident: Incident) -> list[dict]:
    task = db.get(Task, incident.task_id)
    if task.status in TASK_DONE:
        return []
    if task.ends_at <= now():
        late = round((now() - task.starts_at).total_seconds() / 60) + 10
        return [_delay_option(db, event, task, late)]
    start = max(task.starts_at, now())
    options = []
    matches, others = crew.candidates(db, event, task, start)
    for m in matches[:3]:
        options.append({
            "title": f"Ask {m.person.name} to step in", "reasons": m.reasons,
            "tradeoffs": [f"They have {RECOVERY_OFFER_MINUTES} minutes to say yes"],
            "snapshot": _people_snapshot(task, [m.person.id], start),
            "actions": [("offer", {"task_id": task.id, "user_id": m.person.id})],
        })
    # Someone who would be free if they left a less important job.
    order = ["low", "normal", "high", "critical"]
    busy = [p.id for p, problem in others if problem.startswith("Already on")]
    swaps = db.scalars(select(Assignment).join(Task).where(
        Assignment.user_id.in_(busy), Assignment.status.in_(ASSIGNMENT_ON), Task.event_id == event.id,
        Task.id != task.id, Assignment.starts_at < task.ends_at, Assignment.ends_at > start)).all()
    swaps = [a for a in swaps if order.index(a.task.criticality) < order.index(task.criticality)]
    for a in sorted(swaps, key=lambda a: (order.index(a.task.criticality), a.id)):
        if _why_not_after_leaving(db, event, a.user_id, task, start, a.id) is None:
            options.append({
                "title": f"Move {a.user.name} over from “{a.task.title}”",
                "reasons": [f"“{a.task.title}” matters less ({a.task.criticality})", "Can do this task"],
                "tradeoffs": [f"“{a.task.title}” will be a person short"],
                "snapshot": _people_snapshot(task, [a.user_id], start, a.id),
                "actions": [("release", {"assignment_id": a.id}),
                            ("offer", {"task_id": task.id, "user_id": a.user_id})],
            })
            break
    yes, _ = crew.staffing(db, task)
    if yes and task.people_needed > yes:
        options.append({
            "title": f"Carry on with {yes} instead of {task.people_needed}",
            "reasons": ["Nobody new has to be found"], "tradeoffs": ["The task will take longer"],
            "snapshot": {"tasks": {str(task.id): task.version}},
            "actions": [("set_people", {"task_id": task.id, "people": yes})],
        })
    if not matches:
        options.append(_delay_option(db, event, task))
    return options


def _why_not_after_leaving(db, event, user_id, task, start, leaving_id) -> str | None:
    person = crew.load_people(db, event, task.skill_id, only=[user_id])[0]
    leaving = db.get(Assignment, leaving_id)
    person.busy = [s for s in person.busy if s != Slot(leaving.starts_at, leaving.ends_at)]
    return crew.why_not(person, crew.job_for(task, start))


def _resource_options(db: Session, event: Event, incident: Incident) -> list[dict]:
    broken = db.get(Resource, incident.resource_id)
    hit = db.scalars(select(Booking).where(
        Booking.event_id == event.id, Booking.resource_id == broken.id, Booking.status == "confirmed",
        Booking.ends_at > now())).all()
    if not hit:
        return []
    guests = db.scalar(select(func.count()).select_from(Registration).where(
        Registration.event_id == event.id, Registration.status == "confirmed"))
    start = lambda b: max(b.starts_at, now())
    free = bookings.alternatives(db, broken, start(hit[0]), hit[0].ends_at)
    free = [r for r in free if all(not bookings.clashes(db, r.id, start(b), b.ends_at) for b in hit)]
    options = []
    for r in free:
        small = broken.kind == "venue" and (r.capacity or 0) < guests
        ask = bookings.needs_owner_ok(r, event)
        reasons = [f"Free for the whole time and works like {broken.name}"]
        if r.capacity:
            reasons.append(f"Holds {r.capacity}")
        if not ask:
            reasons.append("You can take it right away")
        tradeoffs = (["Its club has to say yes first"] if ask else []) + (
            [f"Too small for all {guests} registered"] if small else []) + (
            [f"It's at {r.location}"] if r.location and r.location != broken.location else [])
        options.append((small, ask, {
            "title": f"Use {r.name} instead", "reasons": reasons, "tradeoffs": tradeoffs,
            "snapshot": {"resources": [{"id": r.id, "starts_at": start(b).isoformat(),
                                        "ends_at": b.ends_at.isoformat()} for b in hit],
                         "bookings": [b.id for b in hit]},
            "actions": [("rebook", {"booking_id": b.id, "resource_id": r.id}) for b in hit],
        }))
    options.sort(key=lambda o: o[:2])
    found = [o for _, _, o in options[:3]]
    task = next((db.get(Task, b.task_id) for b in hit if b.task_id), None)
    if not found and task and task.status not in TASK_DONE:
        found.append(_delay_option(db, event, task))
    return found


def _items(db: Session, event: Event) -> list[schedule.Item]:
    return [schedule.Item(i.id, i.title, i.resource_id, i.starts_at, i.ends_at, i.status == "scheduled")
            for i in db.scalars(select(RunItem).where(
                RunItem.event_id == event.id, RunItem.status != "cancelled").order_by(RunItem.starts_at))]


def _fits_booking(db: Session, event: Event, item: RunItem, moves: list[schedule.Move]) -> tuple[bool, list]:
    """Does the new schedule stay inside the room booking? If not, can the booking be extended?"""
    end = max(m.new_end for m in moves)
    booking = db.scalar(select(Booking).where(
        Booking.event_id == event.id, Booking.resource_id == item.resource_id, Booking.status == "confirmed",
        Booking.starts_at <= item.starts_at, Booking.ends_at >= item.ends_at))
    if booking is None or end <= booking.ends_at:
        return True, []
    if bookings.clashes(db, booking.resource_id, booking.ends_at, end, {booking.id}):
        return False, []
    return True, [("extend_booking", {"booking_id": booking.id, "ends_at": end.isoformat()})]


def _speaker_options(db: Session, event: Event, incident: Incident) -> list[dict]:
    item = db.get(RunItem, incident.run_item_id)
    items = _items(db, event)
    me = next((i for i in items if i.id == item.id), None)
    if me is None or not me.movable:
        return []
    minutes = incident.delay_minutes
    options = []
    following = [i for i in items if i.venue_id == me.venue_id and i.movable and i.starts_at >= me.ends_at]
    if following and following[0].ends_at - following[0].starts_at >= timedelta(minutes=minutes) - (
            following[0].starts_at - me.ends_at):
        moves = schedule.swap(me, following[0])
        options.append((f"Put “{following[0].title}” on first", ["The audience isn't left waiting"],
                        [f"{following[0].title} has to be ready early"], moves))
    pushed = schedule.push(items, item.id, minutes)
    options.append((f"Push “{item.title}” back {minutes} min",
                    ["Keeps the order", "Breaks soak up part of the delay" if len(pushed) < len(following) + 1
                     else "Simple to announce"],
                    [f"{len(pushed) - 1} later item{'s' if len(pushed) != 2 else ''} would move"], pushed))
    out = []
    for title, reasons, tradeoffs, moves in options:
        ok, extra = _fits_booking(db, event, item, moves)
        if not ok:
            continue
        if extra:
            tradeoffs = [*tradeoffs, "The room booking gets extended"]
        out.append({
            "title": title, "reasons": reasons, "tradeoffs": tradeoffs,
            "snapshot": {"items": {str(m.id): m.old_start.isoformat() for m in moves}},
            "actions": [*extra, ("move_items", {"moves": [
                {"id": m.id, "starts_at": m.new_start.isoformat(), "ends_at": m.new_end.isoformat()} for m in moves]})],
        })
    return out


def _gate_options(db: Session, event: Event, incident: Incident) -> list[dict]:
    task = db.get(Task, incident.task_id)
    options = []
    if task.status not in TASK_DONE and task.ends_at > now():
        start = max(task.starts_at, now())
        matches, _ = crew.candidates(db, event, task, start)
        if matches:
            pick = matches[:2]
            names = " and ".join(m.person.name for m in pick)
            options.append({
                "title": f"Open another line with {names}",
                "reasons": [f"{m.person.name}: {m.reasons[0].lower()}" for m in pick],
                "tradeoffs": [f"They have {RECOVERY_OFFER_MINUTES} minutes to say yes"],
                "snapshot": _people_snapshot(task, [m.person.id for m in pick], start),
                "actions": [("set_people", {"task_id": task.id, "people": task.people_needed + len(pick)}),
                            *[("offer", {"task_id": task.id, "user_id": m.person.id}) for m in pick]],
            })
    if event.registration_open:
        options.append({
            "title": "Pause new registrations", "reasons": ["Stops the queue from growing"],
            "tradeoffs": ["Walk-ins will be turned away"], "actions": [("pause_registration", {})],
        })
    return options


def _other_options(db: Session, event: Event, incident: Incident) -> list[dict]:
    task = db.get(Task, incident.task_id) if incident.task_id else None
    return [_delay_option(db, event, task, incident.delay_minutes or 30)] if task and task.status not in TASK_DONE else []


OPTIONS = {
    "no_show": _no_show_options, "equipment_down": _resource_options, "venue_closed": _resource_options,
    "speaker_delay": _speaker_options, "gate_overflow": _gate_options, "other": _other_options,
}


# ---------------------------------------------------------------- approval

def stale_reasons(db: Session, event: Event, plan: RecoveryPlan) -> list[str]:
    """Everything the plan relied on that is no longer true."""
    s, found = plan.snapshot, []
    if s["graph"] != event.graph_version:
        found.append("The plan's tasks or links have changed")
    for task_id, version in s.get("tasks", {}).items():
        task = db.get(Task, int(task_id), populate_existing=True)
        if task is None or task.version != version:
            found.append(f"“{task.title if task else 'A task'}” has changed")
    for p in s.get("people", []):
        task, start = db.get(Task, p["task_id"]), datetime.fromisoformat(p["starts_at"])
        problem = (_why_not_after_leaving(db, event, p["user_id"], task, start, p["freed"]) if p["freed"]
                   else crew.why_person_cannot(db, event, p["user_id"], crew.job_for(task, start)))
        if problem:
            found.append(f"The replacement can't do it any more: {problem[0].lower()}{problem[1:]}")
    for r in s.get("resources", []):
        resource = db.get(Resource, r["id"], populate_existing=True)
        if resource.status != "ok" or bookings.clashes(
                db, r["id"], datetime.fromisoformat(r["starts_at"]), datetime.fromisoformat(r["ends_at"])):
            found.append(f"{resource.name} isn't free any more")
    for item_id, start in s.get("items", {}).items():
        item = db.get(RunItem, int(item_id), populate_existing=True)
        if item is None or item.starts_at != datetime.fromisoformat(start) or item.status != "scheduled":
            found.append("The schedule has changed")
            break
    return found


def approve(db: Session, event: Event, plan: RecoveryPlan, *, actor_id: int, note: str = "") -> RecoveryPlan:
    planning.lock_event(db, event)
    db.refresh(plan, with_for_update=True)
    incident = plan.incident
    cause = cause_of(incident)
    if plan.status == "stale":
        raise conflict("plan_stale", "Things changed since this option was drawn up. Pick from the new ones.")
    if plan.status != "awaiting_approval":
        raise conflict("already_decided", f"This option was already {plan.status}.")
    problems = stale_reasons(db, event, plan)
    if not problems:
        plan.decided_by, plan.decided_at, plan.decision_note = actor_id, now(), note
        try:
            # A savepoint: either every action lands or none do.
            with db.begin_nested():
                move(db, "recovery_plan", plan, "approved", f"Approved: {plan.title}", actor_id=actor_id,
                     event_id=event.id, cause=cause)
                for other in incident.plans:
                    if other.id != plan.id and other.status == "awaiting_approval":
                        move(db, "recovery_plan", other, "cancelled", f"Not needed: {other.title}",
                             actor_id=actor_id, event_id=event.id, cause=cause)
                move(db, "incident", incident, "recovering", f"Fixing it: {plan.title}", actor_id=actor_id,
                     event_id=event.id, cause=cause)
                for action in plan.actions:
                    ACTIONS[action.kind](db, event, action, actor_id, cause)
                    if action.status == "pending":
                        action.status = "done"
                move(db, "recovery_plan", plan, "completed", f"Carried out: {plan.title}", actor_id=actor_id,
                     event_id=event.id, cause=cause)
        except AppError as exc:
            problems = [exc.message]
        except IntegrityError:
            problems = ["Someone else took that person or item a moment ago"]
    if problems:
        db.refresh(plan)
        db.refresh(incident)
        analyse(db, event, incident, actor_id=actor_id)
        db.commit()
        raise conflict("plan_stale", "Things changed, so nothing was applied. Here are fresh options.", reasons=problems)
    settle(db, event, incident, actor_id=actor_id)
    return plan


def reject(db: Session, event: Event, plan: RecoveryPlan, *, actor_id: int, note: str) -> None:
    move(db, "recovery_plan", plan, "rejected", f"Turned down: {plan.title} ({note})", actor_id=actor_id,
         event_id=event.id, cause=cause_of(plan.incident))
    plan.decided_by, plan.decided_at, plan.decision_note = actor_id, now(), note


# ---------------------------------------------------------------- actions

def _do_offer(db, event, action, actor_id, cause):
    task = db.get(Task, action.params["task_id"])
    a = crew.offer(db, event, task, action.params["user_id"], actor_id=actor_id, minutes=RECOVERY_OFFER_MINUTES,
                   cause=cause, starts_at=max(task.starts_at, now()))
    action.params = {**action.params, "assignment_id": a.id}
    action.status = "waiting"


def _do_release(db, event, action, actor_id, cause):
    a = db.get(Assignment, action.params["assignment_id"])
    crew.release(db, a, actor_id=actor_id, cause=cause)
    db.flush()
    tell(db, [a.user_id], f"You're off “{a.task.title}”", "You're needed somewhere more urgent.", link="/me",
         event_id=event.id)


def _do_set_people(db, event, action, actor_id, cause):
    task = db.get(Task, action.params["task_id"])
    task.people_needed = action.params["people"]
    task.version += 1
    record(db, "task", task, f"“{task.title}” now needs {task.people_needed}", actor_id=actor_id, event_id=event.id,
           cause=cause)
    db.flush()  # the offers that follow re-read this row
    crew.sync_task_status(db, task, actor_id=actor_id, cause=cause)


def _do_delay_task(db, event, action, actor_id, cause):
    task = db.get(Task, action.params["task_id"])
    shift = timedelta(minutes=action.params["minutes"])
    planning.move_task(db, event, task, task.starts_at + shift, task.ends_at + shift, actor_id=actor_id, cause=cause)
    if task.status == "blocked":
        move(db, "task", task, "ready", f"“{task.title}” is ready again", actor_id=actor_id, event_id=event.id, cause=cause)
        task.blocked_reason = ""
        crew.sync_task_status(db, task, actor_id=actor_id, cause=cause)


def _do_rebook(db, event, action, actor_id, cause):
    old, new = db.get(Booking, action.params["booking_id"]), db.get(Resource, action.params["resource_id"])
    bookings.cancel(db, old, actor_id=actor_id, cause=cause)
    booking = bookings.book(db, event, new, max(old.starts_at, now()), old.ends_at, actor_id=actor_id,
                            task_id=old.task_id, cause=cause)
    for item in db.scalars(select(RunItem).where(
            RunItem.event_id == event.id, RunItem.resource_id == old.resource_id, RunItem.status == "scheduled",
            RunItem.starts_at < old.ends_at, RunItem.ends_at > old.starts_at)):
        item.resource_id = new.id
        record(db, "run_item", item, f"“{item.title}” moved to {new.name}", actor_id=actor_id, event_id=event.id, cause=cause)
    if booking.status == "requested":
        action.params = {**action.params, "new_booking_id": booking.id}
        action.status = "waiting"


def _do_extend_booking(db, event, action, actor_id, cause):
    booking = db.get(Booking, action.params["booking_id"])
    booking.ends_at = datetime.fromisoformat(action.params["ends_at"])
    record(db, "booking", booking, f"{booking.resource.name} booked for longer", actor_id=actor_id, event_id=event.id,
           cause=cause)
    db.flush()


def _do_move_items(db, event, action, actor_id, cause):
    first = db.get(RunItem, action.params["moves"][0]["id"])
    late = round((datetime.fromisoformat(action.params["moves"][0]["starts_at"]) - first.starts_at).total_seconds() / 60)
    for m in action.params["moves"]:
        item = db.get(RunItem, m["id"])
        item.starts_at, item.ends_at = datetime.fromisoformat(m["starts_at"]), datetime.fromisoformat(m["ends_at"])
        record(db, "run_item", item, f"“{item.title}” has a new time", actor_id=actor_id, event_id=event.id, cause=cause)
    moved = len(action.params["moves"]) - 1
    after = f" {moved} more session{'s' if moved > 1 else ''} moved with it." if moved else ""
    if event.status in ("approved", "live"):  # before that, nobody outside the team knows the times
        alerts.announce(db, event, "delay", f"“{first.title}” starts {late} min later", f"The new times are on the timetable.{after}",
                        actor_id=actor_id, team_link=f"/events/{event.id}/schedule")


def _do_pause(db, event, action, actor_id, cause):
    event.registration_open = False
    record(db, "event", event, "Registrations paused", actor_id=actor_id, event_id=event.id, cause=cause)


ACTIONS = {
    "offer": _do_offer, "release": _do_release, "set_people": _do_set_people, "delay_task": _do_delay_task,
    "rebook": _do_rebook, "extend_booking": _do_extend_booking, "move_items": _do_move_items,
    "pause_registration": _do_pause,
}


# ---------------------------------------------------------------- closing the loop

def settle(db: Session, event: Event, incident: Incident, *, actor_id: int | None) -> None:
    """Resolve once nobody's answer is outstanding."""
    db.flush()
    if incident.status != "recovering":
        return
    waiting = any(a.status == "waiting" for p in incident.plans if p.status == "completed" for a in p.actions)
    if not waiting:
        resolve(db, event, incident, "Fixed", actor_id=actor_id)


def resolve(db: Session, event: Event, incident: Incident, how: str, *, actor_id: int | None) -> None:
    move(db, "incident", incident, "resolved", f"{how}: {incident.title}", actor_id=actor_id, event_id=event.id,
         cause=cause_of(incident))
    incident.resolved_at = now()
    team = alerts.everyone(db, event)[0]
    for who in crew.organisers(db, event) | {incident.reporter_id}:  # a guest who asked for help can't open the problem itself
        tell(db, [who], f"{how}: {incident.title}", event_id=event.id,
             link=f"/events/{event.id}/incidents/{incident.id}" if who in team else f"/events/{event.id}/help")


def _waiting_action(db: Session, key: str, value: int) -> RecoveryAction | None:
    return db.scalar(select(RecoveryAction).where(
        RecoveryAction.status == "waiting", RecoveryAction.params[key].as_integer() == value))


def _finish(db: Session, action: RecoveryAction | None, ok: bool, *, actor_id: int | None) -> None:
    if action is None:
        return
    action.status = "done" if ok else "failed"
    incident = db.get(RecoveryPlan, action.plan_id).incident
    event = db.get(Event, incident.event_id)
    if ok:
        settle(db, event, incident, actor_id=actor_id)
    elif incident.status == "recovering":
        db.flush()
        analyse(db, event, incident, actor_id=actor_id)


def after_answer(db: Session, assignment: Assignment, *, actor_id: int | None) -> None:
    _finish(db, _waiting_action(db, "assignment_id", assignment.id), assignment.status == "accepted", actor_id=actor_id)


def after_booking(db: Session, booking: Booking, *, actor_id: int | None) -> None:
    _finish(db, _waiting_action(db, "new_booking_id", booking.id), booking.status == "confirmed", actor_id=actor_id)


# ---------------------------------------------------------------- chaos lab

SCENARIOS = {
    "no_show": "A key volunteer doesn't turn up",
    "speaker_delay": "The next speaker is running 40 min late",
    "equipment_down": "Sound gear stops working",
    "venue_closed": "The main venue is suddenly closed",
    "gate_overflow": "The entry queue is out of control",
}


def chaos(db: Session, event: Event, scenario: str, *, actor_id: int) -> Incident:
    """Break something real in this event's data and let the ordinary engine deal with it."""
    soon = now()
    data = {"kind": scenario, "title": "", "description": "Started from Chaos Lab."}
    if scenario == "no_show":
        rank = {"critical": 0, "high": 1, "normal": 2, "low": 3}
        crewed = db.scalars(select(Assignment).join(Task).where(
            Task.event_id == event.id, Assignment.status.in_(ASSIGNMENT_ON), Assignment.ends_at > soon,
            Task.status.not_in(TASK_DONE))).all()
        # Prefer skilled critical work, soonest first.
        crewed.sort(key=lambda a: (rank[a.task.criticality], a.task.skill_id is None, a.starts_at, a.id))
        if crewed:
            data |= {"assignment_id": crewed[0].id, "title": f"{crewed[0].user.name} hasn't turned up for “{crewed[0].task.title}”"}
    elif scenario in ("equipment_down", "venue_closed"):
        kind = "equipment" if scenario == "equipment_down" else "venue"
        found = db.scalars(select(Booking).join(Resource).where(
            Booking.event_id == event.id, Booking.status == "confirmed", Booking.ends_at > soon, Resource.kind == kind,
            Resource.status == "ok").order_by(Booking.task_id.is_(None), Resource.capacity.desc(), Booking.starts_at)).first()
        if found:
            verb = "has stopped working" if kind == "equipment" else "has been closed"
            data |= {"resource_id": found.resource_id, "title": f"{found.resource.name} {verb}"}
    elif scenario == "speaker_delay":
        item = db.scalars(select(RunItem).where(
            RunItem.event_id == event.id, RunItem.status == "scheduled", RunItem.starts_at > soon,
            RunItem.speaker != "").order_by(RunItem.starts_at)).first()
        if item:
            data |= {"run_item_id": item.id, "delay_minutes": 40, "title": f"{item.speaker} is running 40 min late"}
    elif scenario == "gate_overflow":
        task = db.scalars(select(Task).where(
            Task.event_id == event.id, Task.title.ilike("%registration%"), Task.ends_at > soon,
            Task.status.not_in(TASK_DONE)).order_by(Task.starts_at.desc())).first()
        if task:
            data |= {"task_id": task.id, "title": "The entry queue is longer than the desk can handle"}
    if not data["title"]:
        raise conflict("nothing_to_break", "This event has nothing left for that scenario to break.")
    return report(db, event, data, actor_id=actor_id, trusted=True, simulation=True)
