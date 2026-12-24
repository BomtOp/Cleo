"""Who does what: an event's committee, its departments, and each person's own details."""
import secrets
from collections import Counter
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import exists, func, or_, select

from ..core.db import now
from ..core.errors import conflict, forbidden, invalid
from ..core.history import INCIDENT_CLOSED, TASK_DONE, audit
from ..core.idempotency import Key, once
from ..core.permissions import INSIDE, MANAGE, club_role, event_role, get_event, need_club, runs_team
from ..core.security import DB, Me
from ..models import (
    Assignment, Availability, Booking, BudgetLine, CalendarEntry, Club, ClubMembership, Committee, CommitteeRole, Event, EventMember, EventPost, EventTeam, Incident, Paper, Permission,
    Photo, Resource, Risk, RunItem, SwapRequest, Task, User)
from ..services.notify import tell
from ..services.pictures import shrink
from ..services.report import spent_by_team
from .clubs import get_or_404, names

router = APIRouter(tags=["committee"])
TITLES = {"patron": "Event patron", "faculty": "Faculty coordinator", "head": "Event head", "co_head": "Co-head", "secretary": "Organising secretary", "dept_head": "Head", "joint_head": "Joint head",
          "team_lead": "Team lead", "member": "Committee member", "volunteer": "Volunteer"}
LEVELS = list(TITLES)
TOP = ("head", "co_head", "secretary")  # these run the whole event, so they get an organiser's access
IN_TEAM = ("dept_head", "joint_head", "team_lead", "member", "volunteer")
Level = Literal["patron", "faculty", "head", "co_head", "secretary", "dept_head", "joint_head", "team_lead", "member", "volunteer"]


_WHOLE = ["head", "co_head", "secretary", "faculty", "patron"]
ANSWERS_TO = {  # who someone answers to when nobody has said; the first that exists. A star means in the same department.
    "patron": [], "faculty": ["patron"], "head": ["faculty", "patron"], "co_head": ["head", "faculty", "patron"], "secretary": ["head", "co_head", "faculty", "patron"], "dept_head": _WHOLE,
    "joint_head": ["dept_head*", *_WHOLE], "team_lead": ["dept_head*", "joint_head*", *_WHOLE], "member": ["dept_head*", "joint_head*", "team_lead*", *_WHOLE], "volunteer": ["team_lead*", "dept_head*", "joint_head*", *_WHOLE]}


def reporting(posts: list) -> dict[int, int | None]:
    out = {}
    for p in posts:
        first = next((q.id for level in ANSWERS_TO[p.level] for q in posts if q.level == level.rstrip("*") and q.id != p.id
                      and (not level.endswith("*") or (p.team_id and q.team_id == p.team_id))), None)
        out[p.id] = p.reports_to_id or first
    for start in out:  # a chosen line and an assumed one can meet in a circle; cut it so the chart always has a top
        seen, at = {start}, start
        while out.get(at):
            if out[at] in seen:
                out[at] = None
                break
            at = out[at]
            seen.add(at)
    return out


@router.get("/events/{event_id}/committee")
def committee(event_id: int, user: Me, db: DB):
    """The whole chart. Organisers and department heads from before the chart existed are filled in, so it is never empty."""
    e = get_event(db, user, event_id, *INSIDE)
    posts = list(db.scalars(select(EventPost).where(EventPost.event_id == e.id).order_by(EventPost.id)))
    teams = db.scalars(select(EventTeam).where(EventTeam.event_id == e.id).order_by(EventTeam.name)).all()
    placed = {p.user_id for p in posts}
    # Someone given access on the Team page, without a place on the chart yet. Their id is below zero so it can't be edited here.
    for m in db.scalars(select(EventMember).where(EventMember.event_id == e.id)):
        if m.user_id not in placed:
            lead = m.role == "lead"
            posts.append(EventPost(id=-m.user_id, event_id=e.id, level="head" if lead else "co_head", title="Event head" if lead else "Organiser", user_id=m.user_id, responsibilities=""))
    people = {u.id: u for u in db.scalars(select(User).where(User.id.in_({p.user_id for p in posts})))}
    jobs: dict[int, list[int]] = {t.id: [0, 0] for t in teams}
    for team_id, status, n in db.execute(select(Task.team_id, Task.status, func.count()).where(Task.event_id == e.id, Task.kind == "task", Task.status != "cancelled", Task.team_id.is_not(None)).group_by(Task.team_id, Task.status)):
        jobs[team_id][1] += n
        jobs[team_id][0] += n if status in TASK_DONE else 0
    crew = dict(db.execute(select(Task.team_id, func.count(func.distinct(Assignment.user_id))).join(Assignment).where(
        Task.event_id == e.id, Assignment.status.in_(("accepted", "active", "completed"))).group_by(Task.team_id)).all())
    manage, lines = event_role(db, user, e) in MANAGE, reporting(posts)
    return {
        "can_manage": manage, "is_lead": event_role(db, user, e) == "lead",
        "posts": [{"id": p.id, "level": p.level, "title": p.title, "team_id": p.team_id, "user_id": p.user_id, "name": people[p.user_id].name, "photo": people[p.user_id].photo,
                   "department": people[p.user_id].department, "reports_to": lines[p.id], "responsibilities": p.responsibilities,
                   "can_edit": p.id > 0 and _may_place(db, user, e, p.level, p.team_id)} for p in sorted(posts, key=lambda p: LEVELS.index(p.level))],
        "teams": [{"id": t.id, "name": t.name, "done": jobs[t.id][0], "jobs": jobs[t.id][1], "crew": crew.get(t.id, 0), "mine": runs_team(db, user, e, t.id)} for t in teams]}


class PostIn(BaseModel):
    level: Level
    user_id: int
    team_id: int | None = None
    title: str = Field("", max_length=60)
    responsibilities: str = Field("", max_length=500)
    reports_to_id: int | None = None


def _may_place(db, user: User, e: Event, level: str, team_id: int | None) -> bool:
    role = event_role(db, user, e)
    if level in TOP:
        return role == "lead"  # the whole event's access comes with it
    if role in MANAGE:
        return True
    return level in ("team_lead", "member", "volunteer") and runs_team(db, user, e, team_id)


def _check(db, user: User, e: Event, body: PostIn, post_id: int | None = None) -> None:
    if e.status in ("closed", "cancelled"):
        raise conflict("over", "This event is over, so its committee is on the record.")
    if not _may_place(db, user, e, body.level, body.team_id):
        raise forbidden("Only the event's lead can choose who runs the whole event." if body.level in TOP else "Department heads can only change their own team.")
    if body.level in ("dept_head", "joint_head") and not body.team_id:
        raise invalid("Pick the department they'll run.")
    if body.level not in IN_TEAM and body.team_id:
        raise invalid("That place covers the whole event, so leave the department empty.")
    if body.team_id:
        get_or_404(db, EventTeam, body.team_id, "department", event_id=e.id)
    person = get_or_404(db, User, body.user_id, "person", institution_id=user.institution_id)
    if body.level == "faculty" and person.campus_role == "student":
        raise invalid("A faculty coordinator has to be a member of staff.")
    seen, up = {post_id}, body.reports_to_id
    while up:  # nobody can end up reporting to themselves through other people
        if up in seen:
            raise invalid("That would make a circle: they'd end up reporting to themselves.")
        seen.add(up)
        up = get_or_404(db, EventPost, up, "place", event_id=e.id).reports_to_id


def _apply(db, user: User, e: Event, p: EventPost) -> None:
    """Access follows the chart: the top of it runs the event, a department's head runs their department."""
    if p.level in TOP and not db.get(EventMember, (e.id, p.user_id)):
        db.add(EventMember(event_id=e.id, user_id=p.user_id, role="organiser"))
        audit(db, "event_access", "event", e.id, f"{db.get(User, p.user_id).name}: organiser, as {p.title}", actor_id=user.id, event_id=e.id)
    if p.level == "dept_head":
        db.get(EventTeam, p.team_id).lead_id = p.user_id


def _title(db, body: PostIn) -> str:
    if body.title.strip():
        return body.title.strip()
    return f"{TITLES[body.level]}, {db.get(EventTeam, body.team_id).name}" if body.team_id else TITLES[body.level]


@router.post("/events/{event_id}/committee", status_code=201)
def appoint(event_id: int, body: PostIn, user: Me, db: DB, key: Key = None):
    e = get_event(db, user, event_id, *INSIDE)
    _check(db, user, e, body)

    def work():
        if db.scalar(select(EventPost.id).where(EventPost.event_id == e.id, EventPost.user_id == body.user_id, EventPost.level == body.level, EventPost.team_id.is_not_distinct_from(body.team_id))):
            raise conflict("has_place", "They already have that place.")
        p = EventPost(event_id=e.id, **body.model_dump() | {"title": _title(db, body)})
        db.add(p)
        db.flush()
        _apply(db, user, e, p)
        audit(db, "appointed", "event_post", p.id, f"{db.get(User, p.user_id).name}: {p.title}", actor_id=user.id, event_id=e.id)
        tell(db, {p.user_id} - {user.id}, f"You're {p.title} at {e.name}", p.responsibilities, link=f"/events/{e.id}/committee", event_id=e.id)
        return {"id": p.id}

    return once(db, user, key, work)


@router.put("/committee/{post_id}")
def change_post(post_id: int, body: PostIn, user: Me, db: DB):
    p = get_or_404(db, EventPost, post_id, "place")
    e = get_event(db, user, p.event_id, *INSIDE)
    if not _may_place(db, user, e, p.level, p.team_id):
        raise forbidden("That place isn't yours to change.")
    _check(db, user, e, body, p.id)
    moved = p.user_id != body.user_id
    if moved or p.level != body.level or p.team_id != body.team_id:
        _undo(db, user, e, p)
    old = f"{db.get(User, p.user_id).name}, {p.title}"
    for k, v in body.model_dump().items():
        setattr(p, k, v)
    p.title = _title(db, body)
    db.flush()
    _apply(db, user, e, p)
    db.expire(p, ["user"])
    audit(db, "post_changed", "event_post", p.id, f"{old} is now {db.get(User, p.user_id).name}, {p.title}", actor_id=user.id, event_id=e.id)
    if moved:
        tell(db, {p.user_id} - {user.id}, f"You're {p.title} at {e.name}", p.responsibilities, link=f"/events/{e.id}/committee", event_id=e.id)
    db.commit()
    return {"ok": True}


def _undo(db, user: User, e: Event, p: EventPost) -> None:
    """Take back the access a place gave, unless another place still gives it. The event's lead always keeps theirs."""
    if p.level == "dept_head" and (t := db.get(EventTeam, p.team_id)) and t.lead_id == p.user_id:
        t.lead_id = None
    if p.level in TOP:
        m = db.get(EventMember, (e.id, p.user_id))
        others = db.scalar(select(exists().where(EventPost.event_id == e.id, EventPost.user_id == p.user_id, EventPost.level.in_(TOP), EventPost.id != p.id)))
        if m and m.role != "lead" and not others:
            db.delete(m)
            audit(db, "event_access", "event", e.id, f"{p.user.name}: no longer an organiser", actor_id=user.id, event_id=e.id)


@router.delete("/committee/{post_id}")
def remove_post(post_id: int, user: Me, db: DB):
    p = get_or_404(db, EventPost, post_id, "place")
    e = get_event(db, user, p.event_id, *INSIDE)
    if e.status in ("closed", "cancelled"):
        raise conflict("over", "This event is over, so its committee is on the record.")
    if not _may_place(db, user, e, p.level, p.team_id):
        raise forbidden("That place isn't yours to change.")
    _undo(db, user, e, p)
    audit(db, "left_post", "event_post", p.id, f"{p.user.name}: {p.title}", actor_id=user.id, event_id=e.id)
    db.delete(p)
    db.commit()
    return {"ok": True}


# ---- dashboards

@router.get("/events/{event_id}/desk")
def desk(event_id: int, user: Me, db: DB):
    """Everything the event's head needs to see at once. Every figure is counted from the records."""
    from ..services import lifecycle, planning

    e = get_event(db, user, event_id, *MANAGE, "faculty")
    chart = committee(event_id, user, db)
    tasks = db.scalars(select(Task).where(Task.event_id == e.id, Task.kind == "task", Task.status != "cancelled")).all()
    todo = [t for t in tasks if t.status not in TASK_DONE]
    count = lambda col, *where: dict(db.execute(select(col, func.count()).where(*where).group_by(col)).all())
    lines = db.scalars(select(BudgetLine).where(BudgetLine.event_id == e.id, BudgetLine.kind == "expense")).all()
    papers = count(Paper.status, Paper.event_id == e.id)
    asks = count(Permission.status, Permission.event_id == e.id)
    coming = [{"title": i.title, "at": i.starts_at, "kind": "programme"} for i in db.scalars(select(RunItem).where(RunItem.event_id == e.id, RunItem.starts_at > now(), RunItem.status == "scheduled").order_by(RunItem.starts_at).limit(4))]
    coming += [{"title": i.title, "at": i.starts_at, "kind": i.kind} for i in db.scalars(select(CalendarEntry).where(CalendarEntry.event_id == e.id, CalendarEntry.starts_at > now()).order_by(CalendarEntry.starts_at).limit(4))]
    return {
        "readiness": planning.readiness(db, e)["score"], "teams": chart["teams"],
        "tasks": {"all": len(tasks), "done": len(tasks) - len(todo), "pending": len(todo), "overdue": [{"id": t.id, "title": t.title, "team": t.team.name if t.team else None, "ends_at": t.ends_at} for t in sorted(todo, key=lambda t: t.ends_at) if t.ends_at < now()]},
        "papers": {"approved": papers.get("approved", 0) + asks.get("granted", 0), "waiting": sum(papers.get(s, 0) for s in ("draft", "submitted", "under_review")) + asks.get("waiting", 0),
                   "trouble": papers.get("rejected", 0) + papers.get("revision", 0) + asks.get("denied", 0)},
        "money": {"planned": sum(x.planned for x in lines), "spent": sum(x.actual for x in lines)},
        "bookings": count(Booking.status, Booking.event_id == e.id),
        "needs": [{"id": r.id, "name": r.name} for r in db.scalars(select(Resource).join(Booking).where(Booking.event_id == e.id, Booking.status.in_(("requested", "confirmed")), Resource.status != "ok"))],
        "coming": sorted(coming, key=lambda x: x["at"])[:5],
        "risks": [{"id": r.id, "title": r.title, "score": r.likelihood * r.impact, "fallback": r.fallback} for r in db.scalars(select(Risk).where(Risk.event_id == e.id, Risk.status != "closed").order_by((Risk.likelihood * Risk.impact).desc()).limit(3))],
        "steps": lifecycle.steps(db, e) + [{"name": "Handover", "state": "todo", "note": "The next committee gets it all from the club's Handover page", "page": "", "club": e.club_id}],
        "problems": db.scalar(select(func.count()).select_from(Incident).where(Incident.event_id == e.id, Incident.status.not_in(INCIDENT_CLOSED))),
    }


@router.get("/events/{event_id}/departments/{team_id}")
def department(event_id: int, team_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *INSIDE)
    t = get_or_404(db, EventTeam, team_id, "department", event_id=e.id)
    manage = runs_team(db, user, e, t.id)
    posts = [p for p in committee(event_id, user, db)["posts"] if p["team_id"] == t.id]
    tasks = db.scalars(select(Task).where(Task.event_id == e.id, Task.team_id == t.id, Task.status != "cancelled").order_by(Task.starts_at)).all()
    shifts = db.scalars(select(Assignment).where(Assignment.task_id.in_([x.id for x in tasks]), Assignment.status.in_(("offered", "accepted", "active", "completed", "no_show"))).order_by(Assignment.starts_at)).all()
    people = {p["user_id"]: p for p in posts}
    for a in shifts:
        people.setdefault(a.user_id, {"id": 0, "level": "volunteer", "title": "On a shift", "user_id": a.user_id, "name": a.user.name, "photo": a.user.photo, "can_edit": False, "responsibilities": ""})
    ids = list(people)
    on = {a.user_id for a in db.scalars(select(Assignment).where(Assignment.user_id.in_(ids), Assignment.status.in_(("accepted", "active")), Assignment.starts_at <= now(), Assignment.ends_at > now()))}
    free = set(db.scalars(select(Availability.user_id).where(Availability.user_id.in_(ids), Availability.starts_at <= now(), Availability.ends_at > now())))
    hours = Counter()
    for a in shifts:
        hours[a.user_id] += (a.ends_at - a.starts_at).total_seconds() / 3600 if a.status != "no_show" else 0
    contact = {u.id: u for u in db.scalars(select(User).where(User.id.in_(ids)))} if manage else {}
    real = [x for x in tasks if x.kind == "task"]
    kit = db.execute(select(Booking, Resource.name).join(Resource).where(Booking.task_id.in_([x.id for x in tasks]), Booking.status.in_(("requested", "confirmed", "rejected"))).order_by(Booking.starts_at)).all()
    asks = db.scalars(select(Permission).where(Permission.event_id == e.id, Permission.status == "waiting", func.lower(Permission.holder).contains(t.name.lower()))).all()
    swaps = db.scalars(select(SwapRequest).join(Assignment).where(Assignment.task_id.in_([x.id for x in tasks]), SwapRequest.status == "agreed")).all() if manage else []
    return {
        "id": t.id, "name": t.name, "looks_after": t.looks_after, "can_give": event_role(db, user, e) in MANAGE, "budget": next((s for s in spent_by_team(db, e) if s["id"] == t.id), None) if manage else None, "can_manage": manage and e.status not in ("closed", "cancelled"), "done": sum(x.status in TASK_DONE for x in real), "jobs": len(real),
        "people": [{**p, "now": "on a shift" if i in on else "free" if i in free else "away", "hours": round(hours[i], 1), "phone": contact[i].phone if i in contact else ""} for i, p in people.items()],
        "tasks": [{"id": x.id, "title": x.title, "status": x.status, "starts_at": x.starts_at, "ends_at": x.ends_at, "late": x.status not in TASK_DONE and x.ends_at < now(), "people_needed": x.people_needed,
                   "who": [a.user.name for a in shifts if a.task_id == x.id and a.status in ("accepted", "active", "completed")]} for x in tasks],
        "kit": [{"id": b.id, "name": n, "status": b.status, "starts_at": b.starts_at, "ends_at": b.ends_at} for b, n in kit],
        "waiting": [{"title": x.title, "detail": f"{x.decider} hasn't answered", "link": f"/events/{e.id}/permissions"} for x in asks]
        + [{"title": f"{s.assignment.user.name} wants to swap", "detail": s.assignment.task.title, "link": f"/events/{e.id}/crew"} for s in swaps]}


class Duty(BaseModel):
    area: Literal["", "photos", "guests", "sponsors", "money", "kit"]


@router.put("/events/{event_id}/departments/{team_id}/area")
def give_area(event_id: int, team_id: int, body: Duty, user: Me, db: DB):
    """Let a department's head run one part of the whole event, such as its photos."""
    e = get_event(db, user, event_id, *MANAGE)
    t = get_or_404(db, EventTeam, team_id, "department", event_id=e.id)
    t.looks_after = body.area
    audit(db, "department_area", "event_team", t.id, f"{t.name}: {body.area or 'nothing extra'}", actor_id=user.id, event_id=e.id)
    db.commit()
    return {"ok": True}


# ---- people

class Details(BaseModel):
    roll_no: str = Field("", max_length=30)
    department: str = Field("", max_length=60)
    study_year: str = Field("", max_length=30)
    phone: str = Field("", max_length=20, pattern=r"^[+\d][\d \-]{6,}$|^$")


@router.get("/me/details")
def my_details(user: Me):
    return {"roll_no": user.roll_no, "department": user.department, "study_year": user.study_year, "phone": user.phone, "photo": user.photo, "email": user.email}


@router.put("/me/details")
def save_details(body: Details, user: Me, db: DB):
    for k, v in body.model_dump().items():
        setattr(user, k, v.strip())
    db.commit()
    return {"ok": True}


class Picture(BaseModel):
    data: str | None = None


@router.put("/me/photo")
def my_photo(body: Picture, user: Me, db: DB):
    if user.photo and (old := db.scalar(select(Photo).where(Photo.key == user.photo))):
        db.delete(old)
    user.photo = ""
    if body.data:
        full, thumb, w, h = shrink(body.data)
        p = Photo(key=secrets.token_urlsafe(16), user_id=user.id, kind="person", full=full, thumb=thumb, width=w, height=h)
        db.add(p)
        user.photo = p.key
    db.commit()
    return {"photo": user.photo}


def may_reach(db, me: User, who: User) -> bool:
    """Phone, email and roll number are for the person, the campus office, and whoever is organising them right now."""
    if me.id == who.id or me.campus_role == "admin":
        return True
    leads = select(ClubMembership.club_id).where(ClubMembership.user_id == me.id, ClubMembership.status == "active", ClubMembership.role != "member")
    if db.scalar(select(exists().where(ClubMembership.user_id == who.id, ClubMembership.status == "active", ClubMembership.club_id.in_(leads)))):
        return True
    running = select(EventMember.event_id).where(EventMember.user_id == me.id)
    heading = select(EventPost.team_id).where(EventPost.user_id == me.id, EventPost.level.in_(("dept_head", "joint_head")))
    alive = Event.status.not_in(("closed", "cancelled"))
    return bool(db.scalar(select(Assignment.id).join(Task).join(Event).where(
        Assignment.user_id == who.id, Assignment.status.in_(("offered", "accepted", "active")), alive, or_(Task.event_id.in_(running), Task.team_id.in_(heading))).limit(1))
        or db.scalar(select(EventPost.id).join(Event, Event.id == EventPost.event_id).where(
            EventPost.user_id == who.id, alive, or_(EventPost.event_id.in_(running), EventPost.team_id.in_(heading))).limit(1)))


@router.get("/people/{person_id}")
def person(person_id: int, user: Me, db: DB):
    who = get_or_404(db, User, person_id, "person", institution_id=user.institution_id)
    close = may_reach(db, user, who)
    rows = db.execute(select(Assignment, Task, Event).join(Task, Task.id == Assignment.task_id).join(Event, Event.id == Task.event_id).where(
        Assignment.user_id == who.id, Assignment.status.in_(("accepted", "active", "completed", "no_show"))).order_by(Assignment.starts_at.desc())).all() if close else []
    past = [r for r in rows if r[0].status in ("completed", "no_show")]
    clubs = db.execute(select(ClubMembership.role, Club.id, Club.name).join(Club).where(ClubMembership.user_id == who.id, ClubMembership.status == "active")).all()
    jobs = db.execute(select(CommitteeRole, Club.name).join(Committee, Committee.id == CommitteeRole.committee_id).join(Club, Club.id == Committee.club_id).where(CommitteeRole.user_id == who.id, Committee.is_current)).all()
    posts = [(p, e) for p, e in db.execute(select(EventPost, Event).join(Event, Event.id == EventPost.event_id).where(EventPost.user_id == who.id, Event.status != "cancelled").order_by(Event.starts_at.desc()))
             if e.status in ("closed", "approved", "live", "wrap_up") or event_role(db, user, e) in INSIDE]
    managers = {}
    for p, e in posts:
        if e.status != "closed" and event_role(db, user, e) in INSIDE:
            chart = {x["id"]: x for x in committee(e.id, user, db)["posts"]}
            managers[p.id] = chart.get(chart[p.id]["reports_to"], {}).get("name")
    return {
        "id": who.id, "name": who.name, "photo": who.photo, "department": who.department, "study_year": who.study_year, "bio": who.bio, "campus_role": who.campus_role, "is_me": who.id == user.id, "close": close,
        "contact": {"email": who.email, "phone": who.phone, "roll_no": who.roll_no} if close else None,
        "skills": [{"name": s.skill.name, "verified": bool(s.verified_by)} for s in who.skills],
        "clubs": [{"id": i, "name": n, "role": r} for r, i, n in clubs], "club_posts": [{"title": r.title, "club": n, "responsibilities": r.responsibilities} for r, n in jobs],
        "posts": [{"id": p.id, "title": p.title, "event": {"id": e.id, "name": e.name, "starts_at": e.starts_at, "status": e.status}, "responsibilities": p.responsibilities, "reports_to": managers.get(p.id)} for p, e in posts],
        "tasks": [{"title": t.title, "event": e.name, "starts_at": a.starts_at, "ends_at": a.ends_at, "status": a.status} for a, t, e in reversed(rows) if a.status in ("accepted", "active")],
        "history": [{"title": t.title, "event": e.name, "starts_at": a.starts_at, "ends_at": a.ends_at, "came": a.status == "completed"} for a, t, e in past[:30]],
        "attendance": {"came": sum(a.status == "completed" for a, _, _ in past), "all": len(past)} if close else None}


# ---- the club's own chart

class ClubPost(BaseModel):
    title: str = Field(min_length=2, max_length=60)
    responsibilities: str = Field("", max_length=500)
    department: str = Field("", max_length=60)
    user_id: int
    reports_to_id: int | None = None


@router.get("/clubs/{club_id}/committee")
def club_chart(club_id: int, user: Me, db: DB):
    need_club(db, user, club_id, "member")
    c = db.scalar(select(Committee).where(Committee.club_id == club_id, Committee.is_current))
    if c is None:
        return {"label": "", "posts": [], "can_manage": False}
    who = {u.id: u for u in db.scalars(select(User).where(User.id.in_([r.user_id for r in c.roles])))}
    top = next((r.id for r in c.roles if r.title.lower() == "president"), None)
    return {"label": c.label, "can_manage": user.campus_role == "admin" or club_role(db, user, club_id) == "president", "posts": [
        {"id": r.id, "title": r.title, "user_id": r.user_id, "name": who[r.user_id].name, "photo": who[r.user_id].photo, "department": r.department, "responsibilities": r.responsibilities,
         "reports_to": r.reports_to_id or (top if r.id != top else None), "can_edit": True} for r in sorted(c.roles, key=lambda r: r.id)]}


@router.put("/clubs/{club_id}/committee/{role_id}")
def change_club_post(club_id: int, role_id: int, body: ClubPost, user: Me, db: DB):
    need_club(db, user, club_id, "president")
    c = db.scalar(select(Committee).where(Committee.club_id == club_id, Committee.is_current))
    r = get_or_404(db, CommitteeRole, role_id, "place", committee_id=c.id)
    if not db.scalar(select(ClubMembership.id).where(ClubMembership.club_id == club_id, ClubMembership.user_id == body.user_id, ClubMembership.status == "active")):
        raise invalid("They need to be a club member first.")
    seen, up = {r.id}, body.reports_to_id
    while up:
        if up in seen:
            raise invalid("That would make a circle: they'd end up reporting to themselves.")
        seen.add(up)
        up = get_or_404(db, CommitteeRole, up, "place", committee_id=c.id).reports_to_id
    for k, v in body.model_dump().items():
        setattr(r, k, v)
    audit(db, "committee_changed", "committee_role", r.id, f"{names(db, [r.user_id])[r.user_id]}: {r.title}", actor_id=user.id, club_id=club_id)
    db.commit()
    return {"ok": True}


@router.delete("/clubs/{club_id}/committee/{role_id}")
def remove_club_post(club_id: int, role_id: int, user: Me, db: DB):
    need_club(db, user, club_id, "president")
    c = db.scalar(select(Committee).where(Committee.club_id == club_id, Committee.is_current))
    r = get_or_404(db, CommitteeRole, role_id, "place", committee_id=c.id)
    if r.title.lower() == "president":
        raise conflict("president", "Use the handover to change the president.")
    audit(db, "committee_changed", "committee_role", r.id, f"{r.title} was taken off the chart", actor_id=user.id, club_id=club_id)
    db.delete(r)
    db.commit()
    return {"ok": True}
