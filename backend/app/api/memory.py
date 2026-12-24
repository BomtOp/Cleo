"""Money, risks, and what a club keeps after an event: reports, runbooks, patterns and search."""
from datetime import datetime
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, literal_column, or_, select

from ..core.db import now
from ..core.errors import conflict, invalid, not_found
from ..core.history import audit
from ..core.permissions import MANAGE, get_event, need_area, need_club
from ..core.security import DB, Me
from ..models import (
    Announcement,
    Assignment,
    BudgetLine,
    Club,
    Contact,
    Event,
    EventClub,
    EventTeam,
    Expense,
    Handover,
    HandoverItem,
    Incident,
    Payment,
    Registration,
    Resource,
    Review,
    Risk,
    Runbook,
    RunItem,
    SponsorDeliverable,
    Sponsorship,
    Task,
    TaskDependency,
)
from ..services import tickets
from ..services.alerts import showing
from .clubs import get_or_404
from .events import rating
from .reach import club_before, review_out, speakers_out

router = APIRouter(tags=["memory"])
Category = Literal["venue", "food", "stage", "prizes", "travel", "printing", "guests", "kit", "sponsors", "tickets", "grant", "other"]


# ---- money

class LineIn(BaseModel):
    kind: Literal["income", "expense"]
    label: str = Field(min_length=2, max_length=100)
    planned: int = Field(0, ge=0, le=100_000_000)
    actual: int = Field(0, ge=0, le=100_000_000)
    contact_id: int | None = None
    team_id: int | None = None
    category: Category = "other"


@router.get("/events/{event_id}/budget")
def budget(event_id: int, user: Me, db: DB):
    """Internal: co-host clubs with edit rights see it, their ordinary members don't."""
    e = need_area(db, user, event_id, "money", look=True)
    lines = db.scalars(select(BudgetLine).where(BudgetLine.event_id == e.id).order_by(BudgetLine.kind, BudgetLine.id)).all()
    promises = db.scalars(select(SponsorDeliverable).where(
        SponsorDeliverable.event_id == e.id).order_by(SponsorDeliverable.due_at)).all()
    total = lambda kind, col: sum(getattr(x, col) for x in lines if x.kind == kind)
    contact = lambda i: db.get(Contact, i).name if i else None
    return {
        "lines": [{"id": x.id, "kind": x.kind, "label": x.label, "planned": x.planned, "actual": x.actual,
                   "contact": contact(x.contact_id), "team_id": x.team_id, "category": x.category} for x in lines],
        "totals": {"planned_income": total("income", "planned"), "actual_income": total("income", "actual"),
                   "planned_expense": total("expense", "planned"), "actual_expense": total("expense", "actual")},
        "tickets": db.scalar(select(func.coalesce(func.sum(Payment.amount), 0)).where(Payment.event_id == e.id, Payment.status == "paid")),
        "promises": [{"id": p.id, "title": p.title, "sponsor": contact(p.contact_id), "due_at": p.due_at,
                      "done_at": p.done_at, "late": p.done_at is None and p.due_at < now(), "proof": p.proof} for p in promises],
        "contacts": [{"id": c.id, "name": c.name, "kind": c.kind} for c in db.scalars(select(Contact).where(
            or_(Contact.club_id == e.club_id, Contact.shared)))],
    }


@router.post("/events/{event_id}/budget", status_code=201)
def add_line(event_id: int, body: LineIn, user: Me, db: DB):
    e = need_area(db, user, event_id, "money")
    if body.team_id:
        get_or_404(db, EventTeam, body.team_id, "department", event_id=e.id)
    if body.contact_id:
        c = get_or_404(db, Contact, body.contact_id, "contact")
        if c.club_id != e.club_id and not c.shared:
            raise not_found("contact")
    x = BudgetLine(event_id=e.id, **body.model_dump())
    db.add(x)
    db.commit()
    return {"id": x.id}


class Actual(BaseModel):
    """Only what's sent changes."""
    actual: int | None = Field(None, ge=0, le=100_000_000)
    planned: int | None = Field(None, ge=0, le=100_000_000)
    team_id: int | None = None
    category: Category | None = None


@router.patch("/events/{event_id}/budget/{line_id}")
def set_actual(event_id: int, line_id: int, body: Actual, user: Me, db: DB):
    e = need_area(db, user, event_id, "money")
    x = get_or_404(db, BudgetLine, line_id, "line", event_id=e.id)
    db.refresh(x, with_for_update=True)
    new = body.model_dump(exclude_unset=True)
    if new.get("team_id"):
        get_or_404(db, EventTeam, new["team_id"], "department", event_id=e.id)
    if "actual" in new and new["actual"] is not None:
        bills = db.scalar(select(func.coalesce(func.sum(Expense.amount), 0)).where(Expense.line_id == x.id, Expense.status.in_(("approved", "paid"))))
        if new["actual"] < bills:
            raise conflict("bills", f"The approved bills on this line already come to ₹{bills:,}.")
    for k in ("actual", "planned"):
        if new.get(k) is not None and new[k] != getattr(x, k):
            audit(db, f"budget_{k}", "budget_line", x.id, f"{x.label}: {getattr(x, k)} to {new[k]}", actor_id=user.id, event_id=e.id)
            setattr(x, k, new[k])
    if "team_id" in new:
        x.team_id = new["team_id"]
    if new.get("category"):
        x.category = new["category"]
    db.commit()
    return {"ok": True}


@router.delete("/events/{event_id}/budget/{line_id}")
def drop_line(event_id: int, line_id: int, user: Me, db: DB):
    e = need_area(db, user, event_id, "money")
    x = get_or_404(db, BudgetLine, line_id, "line", event_id=e.id)
    if db.scalar(select(Expense.id).where(Expense.line_id == x.id).limit(1)) or db.scalar(select(Sponsorship.id).where(Sponsorship.line_id == x.id)):
        raise conflict("in_use", "Bills or a sponsor belong to this line, so it stays.")
    audit(db, "budget_deleted", "budget_line", x.id, f"{x.label}: planned {x.planned}, real {x.actual}", actor_id=user.id, event_id=e.id)
    db.delete(x)
    db.commit()
    return {"ok": True}


class Promise(BaseModel):
    contact_id: int
    title: str = Field(min_length=2, max_length=120)
    due_at: datetime


@router.post("/events/{event_id}/promises", status_code=201)
def add_promise(event_id: int, body: Promise, user: Me, db: DB):
    e = need_area(db, user, event_id, "sponsors")
    c = get_or_404(db, Contact, body.contact_id, "contact")
    if c.club_id != e.club_id and not c.shared:
        raise not_found("contact")
    db.add(SponsorDeliverable(event_id=e.id, **body.model_dump()))
    db.commit()
    return {"ok": True}


class Kept(BaseModel):
    proof: str = Field("", max_length=300)  # what was done, or a link that shows it


@router.post("/events/{event_id}/promises/{promise_id}/done")
def promise_done(event_id: int, promise_id: int, user: Me, db: DB, body: Kept | None = None):
    e = need_area(db, user, event_id, "sponsors")
    p = get_or_404(db, SponsorDeliverable, promise_id, "promise", event_id=e.id)
    p.done_at = p.done_at or now()
    if body and body.proof.strip():
        p.proof = body.proof.strip()
    db.commit()
    return {"ok": True}


# ---- risks

class RiskIn(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    likelihood: int = Field(ge=1, le=5)
    impact: int = Field(ge=1, le=5)
    fallback: str = Field("", max_length=500)


@router.get("/events/{event_id}/risks")
def risks(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, "lead", "organiser", "faculty")
    rows = db.scalars(select(Risk).where(Risk.event_id == e.id).order_by((Risk.likelihood * Risk.impact).desc(), Risk.id))
    return {"risks": [{"id": r.id, "title": r.title, "likelihood": r.likelihood, "impact": r.impact,
                       "score": r.likelihood * r.impact, "fallback": r.fallback, "status": r.status} for r in rows],
            "spotted": spotted(db, e)}


def spotted(db, e: Event) -> list[str]:
    """Weak points visible in the plan itself."""
    from ..services import crew

    out = []
    for t in db.scalars(select(Task).where(Task.event_id == e.id, Task.criticality == "critical", Task.people_needed == 1,
                                           Task.status.not_in(("completed", "waived", "cancelled")))):
        spare = len(crew.candidates(db, e, t)[0])
        if spare < 2:
            out.append(f"“{t.title}” rests on one person, and only {spare} other could step in")
    for c, n in db.execute(select(Task.title, func.count()).join(TaskDependency, TaskDependency.depends_on_id == Task.id).where(
            Task.event_id == e.id, TaskDependency.kind == "hard", Task.status.not_in(("completed", "waived", "cancelled")))
            .group_by(Task.id).having(func.count() >= 3)):
        out.append(f"{n} tasks wait directly on “{c}”")
    return out


@router.post("/events/{event_id}/risks", status_code=201)
def add_risk(event_id: int, body: RiskIn, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    db.add(Risk(event_id=e.id, **body.model_dump()))
    db.commit()
    return {"ok": True}


@router.post("/events/{event_id}/risks/{risk_id}/status")
def set_risk(event_id: int, risk_id: int, status: Literal["open", "happened", "closed"], user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    get_or_404(db, Risk, risk_id, "risk", event_id=e.id).status = status
    db.commit()
    return {"ok": True}


# ---- report and runbook

@router.get("/events/{event_id}/report")
def report(event_id: int, user: Me, db: DB):
    """Written from the records, so it can't say anything that didn't happen."""
    e = get_event(db, user, event_id, "lead", "organiser", "faculty")
    tasks = db.scalars(select(Task).where(Task.event_id == e.id, Task.kind == "task")).all()
    done = [t for t in tasks if t.status == "completed"]
    late = [t for t in done if t.completed_at and t.completed_at > t.ends_at]
    incidents = db.scalars(select(Incident).where(Incident.event_id == e.id, Incident.status != "duplicate").order_by(Incident.id)).all()
    counts = lambda model, *where: db.scalar(select(func.count()).select_from(model).where(*where))
    people = db.execute(select(func.count(func.distinct(Assignment.user_id)),
                               func.sum(func.extract("epoch", Assignment.ends_at - Assignment.starts_at)) / 3600)
                        .join(Task).where(Task.event_id == e.id, Assignment.status.in_(("active", "completed")))).one()
    spent = db.scalar(select(func.sum(BudgetLine.actual)).where(BudgetLine.event_id == e.id, BudgetLine.kind == "expense")) or 0
    planned = db.scalar(select(func.sum(BudgetLine.planned)).where(BudgetLine.event_id == e.id, BudgetLine.kind == "expense")) or 0
    fixes = {i.id: next((p.title for p in i.plans if p.status == "completed"), None) for i in incidents}
    return {
        "event": e.name, "status": e.status, "lessons": e.lessons,
        "numbers": {
            "registered": counts(Registration, Registration.event_id == e.id, Registration.status == "confirmed"),
            "came": counts(Registration, Registration.event_id == e.id, Registration.checked_in_at.is_not(None)),
            "tasks": len(tasks), "tasks_done": len(done), "tasks_late": len(late),
            "volunteers": people[0], "volunteer_hours": round(float(people[1] or 0), 1),
            "spent": spent, "planned_spend": planned,
        },
        "late": [{"title": t.title, "minutes": round((t.completed_at - t.ends_at).total_seconds() / 60)}
                 for t in sorted(late, key=lambda t: t.ends_at - t.completed_at)],
        "problems": [{"id": i.id, "title": i.title, "status": i.status, "fix": fixes[i.id],
                      "minutes": round((i.resolved_at - i.created_at).total_seconds() / 60) if i.resolved_at else None}
                     for i in incidents],
    }


@router.post("/events/{event_id}/runbook", status_code=201)
def make_runbook(event_id: int, user: Me, db: DB):
    """Keeps the plan that worked: what was needed, in what order, how long it really took, and what went wrong."""
    e = get_event(db, user, event_id, *MANAGE)
    if e.status not in ("wrap_up", "closed"):
        raise conflict("not_over", "Make a runbook once the event is wrapping up.")
    tasks = db.scalars(select(Task).where(Task.event_id == e.id, Task.status.in_(("completed", "waived"))).order_by(Task.starts_at)).all()
    if not tasks:
        raise invalid("No finished tasks to learn from yet.")
    keys = {t.id: f"t{t.id}" for t in tasks}
    links = db.scalars(select(TaskDependency).where(TaskDependency.task_id.in_(keys), TaskDependency.depends_on_id.in_(keys))).all()
    minutes = lambda a, b: round((b - a).total_seconds() / 60)
    content = {
        "tasks": [{
            "key": keys[t.id], "title": t.title, "team": t.team.name if t.team else "", "start": minutes(e.starts_at, t.starts_at),
            "length": minutes(t.starts_at, max(t.ends_at, t.completed_at or t.ends_at)) if t.completed_at and
            t.completed_at - t.ends_at < (t.ends_at - t.starts_at) * 2 else minutes(t.starts_at, t.ends_at),
            "skill": t.skill.name if t.skill else "", "people": t.people_needed, "criticality": t.criticality, "kind": t.kind,
            "needs": [keys[x.depends_on_id] for x in links if x.task_id == t.id and x.kind == "hard"],
            "prefers": [keys[x.depends_on_id] for x in links if x.task_id == t.id and x.kind == "soft"],
        } for t in tasks],
        "problems": [f"{i.title}. Fixed by: {next((p.title for p in i.plans if p.status == 'completed'), 'hand')}"
                     for i in db.scalars(select(Incident).where(Incident.event_id == e.id, Incident.status == "resolved"))],
        "lessons": e.lessons,
    }
    old = db.scalar(select(Runbook).where(Runbook.source_event_id == e.id))
    if old:
        old.content = content
    else:
        old = Runbook(club_id=e.club_id, source_event_id=e.id, title=f"How we ran {e.name}", content=content)
        db.add(old)
    db.commit()
    return {"id": old.id}


@router.get("/clubs/{club_id}/runbooks")
def runbooks(club_id: int, user: Me, db: DB):
    need_club(db, user, club_id, "member")
    return [{"id": r.id, "title": r.title, "created_at": r.created_at, **r.content}
            for r in db.scalars(select(Runbook).where(Runbook.club_id == club_id).order_by(Runbook.id.desc()))]


@router.get("/clubs/{club_id}/patterns")
def patterns(club_id: int, user: Me, db: DB):
    """Which teams tend to run late, from this club's finished events. Says so when there's too little to go on."""
    need_club(db, user, club_id, "lead")
    late: dict[str, list[float]] = {}
    for team, ends, done in db.execute(
            select(EventTeam.name, Task.ends_at, Task.completed_at).select_from(Task)
            .join(Event, Event.id == Task.event_id).join(EventTeam, EventTeam.id == Task.team_id)
            .where(Event.club_id == club_id, Event.status == "closed", Task.status == "completed", Task.completed_at.is_not(None))):
        late.setdefault(team, []).append(max(0, (done - ends).total_seconds() / 60))
    out = []
    for team, mins in late.items():
        if len(mins) < 3:
            continue
        mins.sort()
        out.append({"team": team, "tasks": len(mins), "late_share": round(sum(m > 5 for m in mins) / len(mins), 2),
                    "typical_late": round(mins[len(mins) // 2]), "worst": round(mins[-1])})
    out.sort(key=lambda p: -p["late_share"])
    total = sum(len(m) for m in late.values())
    return {"based_on": total, "enough": bool(out), "teams": out}


# ---- ask the club's memory

@router.get("/clubs/{club_id}/search")
def search(club_id: int, q: str, user: Me, db: DB):
    """Finds passages in records this person may already read, and links to them. It never writes an answer of its own."""
    club = need_club(db, user, club_id, "member")
    from ..core.permissions import RANK, club_role

    lead = user.campus_role == "admin" or RANK[club_role(db, user, club_id)] >= RANK["lead"]
    if len(q.strip()) < 2:
        return []
    docs: list[dict] = []

    def add(kind: str, title: str, text: str, link: str) -> None:
        docs.append({"kind": kind, "title": title, "text": text or "", "link": link})

    for a in db.scalars(select(Announcement).where(Announcement.club_id == club_id)):
        add("Announcement", a.title, a.body, f"/clubs/{club_id}")
    for r in db.scalars(select(Runbook).where(Runbook.club_id == club_id)):
        add("Runbook", r.title, " ".join([r.content.get("lessons", ""), *r.content.get("problems", []),
                                          *(t["title"] for t in r.content["tasks"])]), f"/clubs/{club_id}/memory")
    for i in db.scalars(select(HandoverItem).join(Handover).where(Handover.club_id == club_id)):
        add("Handover", i.title, i.detail, f"/clubs/{club_id}/handover")
    for e in db.scalars(select(Event).join(EventClub).where(EventClub.club_id == club_id, EventClub.status == "active")):
        add("Event", e.name, f"{e.summary} {e.lessons}", f"/events/{e.id}")
        for i in db.scalars(select(Incident).where(Incident.event_id == e.id, Incident.status == "resolved")):
            fix = next((p.title for p in i.plans if p.status == "completed"), "")
            add("Problem", i.title, f"{i.description} Fixed by: {fix or 'hand'}. At {e.name}.", f"/events/{e.id}/incidents/{i.id}")
    for r in db.scalars(select(Resource).where(Resource.owner_club_id == club.id)):
        add("Equipment", r.name, f"{r.category} kept at {r.location}", f"/clubs/{club_id}/assets")
    if lead:
        for c in db.scalars(select(Contact).where(Contact.club_id == club_id)):
            add("Contact", c.name, f"{c.kind} {c.notes}", f"/clubs/{club_id}/network")
    # Postgres ranks the passages: stemming, so "projectors" finds "projector".
    query = func.websearch_to_tsquery("english", " or ".join(q.split()[:12]))
    scored = []
    for d in docs:
        vector = func.setweight(func.to_tsvector("english", d["title"]), literal_column("'A'")).op("||")(func.to_tsvector("english", d["text"]))
        score, snippet = db.execute(select(func.ts_rank(vector, query), func.ts_headline(
            "english", d["text"], query, "MaxWords=28, MinWords=10, StartSel=[[, StopSel=]]"))).one()
        if score > 0.001:
            scored.append((score, {"kind": d["kind"], "title": d["title"], "snippet": snippet, "link": d["link"]}))
    scored.sort(key=lambda s: -s[0])
    return [d for _, d in scored[:8]]


# ---- public page

@router.get("/public/events/{slug}")
def public_event(slug: str, db: DB):
    """Anyone with the link. Only what a poster would say, plus the programme."""
    e = db.scalar(select(Event).where(Event.slug == slug, Event.status.in_(("approved", "live", "wrap_up", "closed"))))
    if e is None:
        raise not_found("event")
    going = db.scalar(select(func.count()).select_from(Registration).where(
        Registration.event_id == e.id, Registration.status == "confirmed"))
    club = db.get(Club, e.club_id)
    return {
        "id": e.id, "name": e.name, "summary": e.summary, "status": e.status, "starts_at": e.starts_at, "ends_at": e.ends_at,
        "club": club.name, "colour": club.colour, "poster": e.poster, "bring": e.bring, "alerts": showing(db, e), "going": going, "seats_left": max(0, e.capacity - tickets.taken(db, e.id)), "registration_open": e.registration_open,
        "price": e.price, "ideas_open": e.ideas_open, "rating": rating(db, Review.event_id == e.id), "club_rating": club_before(db, e),
        "speakers": speakers_out(db, e),
        # First names only: this page is open to the whole internet.
        "reviews": [review_out(x, full_name=False) for x in db.scalars(select(Review).where(
            Review.event_id == e.id, ~Review.hidden, Review.text != "").order_by(Review.created_at.desc(), Review.id.desc()).limit(4))],
        "schedule": [{"id": i.id, "title": i.title, "ends_at": i.ends_at, "speaker": i.speaker, "starts_at": i.starts_at, "status": i.status,
                      "venue": db.get(Resource, i.resource_id).name if i.resource_id else None}
                     for i in db.scalars(select(RunItem).where(RunItem.event_id == e.id, RunItem.status != "cancelled").order_by(RunItem.starts_at))],
    }
