"""The final report, put together from the event's own records. Nothing here is typed in twice, and nothing is made up."""
from collections import Counter

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..core.history import TASK_DONE
from ..models import (
    Assignment, Booking, BudgetLine, Club, Contact, Event, EventMember, EventPost, EventReport, EventTeam, Extra, Idea, Incident, Institution, Paper, Payment, Permission, Photo, PhotoMark, Registration, Resource, Review,
    RunItem, Speaker, SponsorDeliverable, StateTransition, Task, User, Vibe)
from . import pdf

# What people write themselves, and what each box is for.
WORDS = {"objectives": "What we set out to do", "description": "What happened", "winners": "Competitions and winners", "achievements": "What went well", "issues": "What was hard",
         "recommendations": "What we'd do next time", "commitments": "Still to be done"}
TEMPLATES = {"full": "Full report", "short": "Short summary", "money": "Money report"}


def minutes(a, b) -> int:
    return round((b - a).total_seconds() / 60)


def gather(db: Session, e: Event) -> dict:
    count = lambda model, *where: db.scalar(select(func.count()).select_from(model).where(*where)) or 0
    club, inst = db.get(Club, e.club_id), db.get(Institution, e.institution_id)
    tasks = db.scalars(select(Task).where(Task.event_id == e.id, Task.kind == "task", Task.status != "cancelled").order_by(Task.starts_at)).all()
    lines = db.scalars(select(BudgetLine).where(BudgetLine.event_id == e.id).order_by(BudgetLine.id)).all()
    total = lambda kind, col: sum(getattr(x, col) for x in lines if x.kind == kind)
    tickets = db.scalar(select(func.coalesce(func.sum(Payment.amount), 0)).where(Payment.event_id == e.id, Payment.status == "paid"))
    crew = db.execute(select(User.name, User.id, EventTeam.name, Assignment.starts_at, Assignment.ends_at).select_from(Assignment).join(User, User.id == Assignment.user_id).join(Task, Task.id == Assignment.task_id)
                      .outerjoin(EventTeam, EventTeam.id == Task.team_id).where(Task.event_id == e.id, Assignment.status.in_(("active", "completed")))).all()
    hours, teams_of, shown = Counter(), {}, {}
    for name, uid, team, a, b in crew:
        hours[uid] += (b - a).total_seconds() / 3600
        shown[uid] = name
        teams_of.setdefault(uid, set()).add(team or "General")
    posts = db.execute(select(EventPost.title, EventPost.level, User.name, User.department, EventTeam.name).select_from(EventPost).join(User, User.id == EventPost.user_id).outerjoin(EventTeam, EventTeam.id == EventPost.team_id).where(
        EventPost.event_id == e.id).order_by(EventPost.id)).all()
    if not posts:
        posts = [("Event head" if m.role == "lead" else "Organiser", "head", m.user.name, m.user.department, None) for m in db.scalars(select(EventMember).where(EventMember.event_id == e.id))]
    run = db.scalars(select(RunItem).where(RunItem.event_id == e.id).order_by(RunItem.starts_at)).all()
    began, ended = {}, {}
    for s in db.scalars(select(StateTransition).where(StateTransition.event_id == e.id, StateTransition.entity_type == "run_item").order_by(StateTransition.id)):
        if s.to_state == "live":
            began.setdefault(s.entity_id, s.at)
        if s.to_state == "done":
            ended[s.entity_id] = s.at
    incidents = db.scalars(select(Incident).where(Incident.event_id == e.id, Incident.status.not_in(("duplicate", "rejected", "withdrawn")), ~Incident.is_simulation).order_by(Incident.id)).all()
    stars = db.scalars(select(Review.stars).where(Review.event_id == e.id, ~Review.hidden)).all()
    said = db.scalars(select(Review).where(Review.event_id == e.id, ~Review.hidden, Review.text != "").order_by(Review.stars.desc(), Review.id).limit(6)).all()
    done = [t for t in tasks if t.status in TASK_DONE]
    late = [t for t in tasks if t.completed_at and t.completed_at > t.ends_at]
    rooms = db.scalars(select(Resource.name).join(Booking).where(Booking.event_id == e.id, Booking.status == "confirmed", Resource.kind == "venue").distinct().order_by(Resource.name)).all()
    papers = [{"title": p.title, "to": p.addressed_to, "status": p.status, "at": p.decided_at} for p in db.scalars(select(Paper).where(Paper.event_id == e.id).order_by(Paper.id))]
    papers += [{"title": p.title, "to": p.decider, "status": {"granted": "approved", "denied": "rejected"}.get(p.status, "waiting"), "at": p.decided_at} for p in db.scalars(select(Permission).where(Permission.event_id == e.id).order_by(Permission.id))]
    return {
        "event": {"name": e.name, "club": club.name, "institution": inst.name, "starts_at": e.starts_at, "ends_at": e.ends_at, "summary": e.summary, "objectives": e.objectives, "venues": rooms, "capacity": e.capacity, "status": e.status, "poster": e.poster},
        "committee": [{"title": t, "level": lv, "name": n, "department": d, "team": tm} for t, lv, n, d, tm in posts],
        "volunteers": [{"name": shown[u], "teams": sorted(teams_of[u]), "hours": round(h, 1)} for u, h in sorted(hours.items(), key=lambda x: (-x[1], shown[x[0]]))],
        "people": {"registered": count(Registration, Registration.event_id == e.id, Registration.status == "confirmed"), "came": count(Registration, Registration.event_id == e.id, Registration.checked_in_at.is_not(None)),
                   "waitlisted": count(Registration, Registration.event_id == e.id, Registration.status == "waitlisted"), "volunteers": len(hours), "hours": round(sum(hours.values()), 1)},
        "programme": [{"title": i.title, "speaker": i.speaker, "planned": i.starts_at, "until": i.ends_at, "began": began.get(i.id), "ended": ended.get(i.id), "status": i.status,
                       "late": minutes(i.starts_at, began[i.id]) if i.id in began else None} for i in run],
        "guests": [{"name": s.name, "designation": s.designation, "organisation": s.organisation, "part": s.part, "kind": s.kind} for s in db.scalars(select(Speaker).where(Speaker.event_id == e.id).order_by(Speaker.id))],
        "money": {"planned": total("expense", "planned"), "spent": total("expense", "actual"), "expected": total("income", "planned"), "arrived": total("income", "actual"), "tickets": tickets,
                  "lines": [{"kind": x.kind, "label": x.label, "planned": x.planned, "actual": x.actual} for x in lines]},
        "sponsors": [{"name": n, "promise": d.title, "done": d.done_at is not None} for d, n in db.execute(select(SponsorDeliverable, Contact.name).join(Contact).where(SponsorDeliverable.event_id == e.id).order_by(SponsorDeliverable.due_at))],
        "papers": papers,
        "reviews": {"count": len(stars), "average": round(sum(stars) / len(stars), 1) if stars else None, "said": [{"stars": r.stars, "text": r.text} for r in said], "mood": dict(db.execute(select(Vibe.vibe, func.count()).where(Vibe.event_id == e.id).group_by(Vibe.vibe)).all())},
        "problems": [{"title": i.title, "severity": i.severity, "status": i.status, "fix": next((p.title for p in i.plans if p.status == "completed"), None), "minutes": minutes(i.created_at, i.resolved_at) if i.resolved_at else None} for i in incidents],
        "tasks": {"all": len(tasks), "done": len(done), "late": [{"title": t.title, "team": t.team.name if t.team else None, "minutes": minutes(t.ends_at, t.completed_at)} for t in sorted(late, key=lambda t: t.ends_at - t.completed_at)],
                  "open": [t.title for t in tasks if t.status not in TASK_DONE]},
        "ideas": [i.text for i in db.scalars(select(Idea).where(Idea.event_id == e.id, Idea.status == "planned", ~Idea.hidden).limit(5))],
        "by_team": spent_by_team(db, e),
        "extras": count(Extra, Extra.event_id == e.id), "photos": count(Photo, Photo.event_id == e.id, Photo.kind == "album", ~Photo.hidden, *album_ok()), "lessons": e.lessons}


def spent_by_team(db: Session, e: Event) -> list[dict]:
    """Each department's share: what it was given, and what has gone on the lines that are its own."""
    rows = db.execute(select(EventTeam.id, EventTeam.name, func.sum(BudgetLine.planned), func.sum(BudgetLine.actual)).join(BudgetLine, BudgetLine.team_id == EventTeam.id).where(
        BudgetLine.event_id == e.id, BudgetLine.kind == "expense").group_by(EventTeam.id, EventTeam.name).order_by(EventTeam.name))
    return [{"id": i, "name": n, "planned": int(p), "spent": int(a)} for i, n, p, a in rows]


def autopsy(d: dict) -> list[dict]:
    """Planned against what happened, one line each. A line only appears when both halves are on record."""
    out = []

    def add(name: str, planned, actual, ok: bool, note: str = ""):
        out.append({"name": name, "planned": planned, "actual": actual, "ok": ok, "note": note})

    t, m, ppl = d["tasks"], d["money"], d["people"]
    if t["all"]:
        add("Jobs finished", t["all"], t["done"], t["done"] == t["all"], f"{len(t['open'])} left open" if t["open"] else "")
        worst = max(t["late"], key=lambda x: x["minutes"], default=None)
        add("Jobs finished on time", t["done"], t["done"] - len(t["late"]), not t["late"], f"“{worst['title']}” ran longest, {worst['minutes']} minutes over" if worst else "")
    ran = [i for i in d["programme"] if i["late"] is not None]
    if ran:
        slow = [i for i in ran if i["late"] > 5]
        add("Programme started on time", len(ran), len(ran) - len(slow), not slow, f"“{max(slow, key=lambda i: i['late'])['title']}” started {max(i['late'] for i in slow)} minutes late" if slow else "")
    if ppl["registered"]:
        add("People who came", ppl["registered"], ppl["came"], ppl["came"] >= ppl["registered"] * .7, f"{round(100 * ppl['came'] / ppl['registered'])}% of those who signed up")
    if m["planned"]:
        add("Spending", pdf.money(m["planned"]), pdf.money(m["spent"]), m["spent"] <= m["planned"], f"{pdf.money(abs(m['planned'] - m['spent']))} {'under' if m['spent'] <= m['planned'] else 'over'}")
    if d["problems"]:
        fixed = [p for p in d["problems"] if p["status"] == "resolved"]
        took = [p["minutes"] for p in fixed if p["minutes"] is not None]
        add("Problems sorted", len(d["problems"]), len(fixed), len(fixed) == len(d["problems"]), f"{round(sum(took) / len(took))} minutes each on average" if took else "")
    return out


def earlier(db: Session, e: Event) -> Event | None:
    """The edition someone chose, or the club's last finished event whose name only differs by its year."""
    if e.previous_id:
        return db.get(Event, e.previous_id)
    stem = lambda n: " ".join(w for w in n.lower().split() if not w.isdigit())
    old = db.scalars(select(Event).where(Event.club_id == e.club_id, Event.id != e.id, Event.status == "closed", Event.starts_at < e.starts_at).order_by(Event.starts_at.desc()))
    return next((o for o in old if stem(o.name) == stem(e.name)), None)


def compare(now_: dict, then: dict) -> list[dict]:
    pick = lambda d: {"Signed up": d["people"]["registered"], "Came": d["people"]["came"], "Volunteers": d["people"]["volunteers"], "Volunteer hours": d["people"]["hours"], "Spent": d["money"]["spent"],
                      "Money in": d["money"]["arrived"] + d["money"]["tickets"], "Rating": d["reviews"]["average"], "Problems": len(d["problems"]), "Jobs late": len(d["tasks"]["late"]), "Guests": len(d["guests"])}
    a, b = pick(now_), pick(then)
    better_low = {"Problems", "Jobs late"}
    neutral = {"Spent", "Guests", "Volunteers", "Volunteer hours"}
    return [{"name": k, "now": a[k], "then": b[k], "money": k in ("Spent", "Money in"), "better": None if a[k] is None or b[k] is None or a[k] == b[k] or k in neutral else (a[k] < b[k]) == (k in better_low)} for k in a]


STATES = {"approved": "Approved", "rejected": "Turned down", "waiting": "Waiting", "submitted": "Sent", "under_review": "Being read", "draft": "Not sent", "revision": "Needs changes"}


def to_pdf(db: Session, e: Event, r: EventReport, d: dict) -> bytes:
    p, inst, kind = pdf.p, db.get(Institution, e.institution_id), r.template
    w = {k: (r.words.get(k) or "").strip() for k in WORDS}
    w["objectives"], w["description"] = w["objectives"] or e.objectives, w["description"] or e.summary
    ev, ppl, m = d["event"], d["people"], d["money"]
    s: list = [p(ev["name"], pdf.H1), p(f"{TEMPLATES[kind]}. {({'draft': 'Draft', 'submitted': 'Sent for review', 'reviewed': 'Reviewed', 'approved': 'Approved'})[r.status]}, version {r.version}.", pdf.SMALL), pdf.Spacer(1, 8)]
    when = f"{pdf.day(e.starts_at)}, {pdf.clock(e.starts_at)} to {'' if pdf.day(e.starts_at) == pdf.day(e.ends_at) else pdf.day(e.ends_at) + ', '}{pdf.clock(e.ends_at)}"
    s.append(pdf.facts([("Organised by", ev["club"]), ("When", when), ("Where", ", ".join(ev["venues"]) or "Not recorded"), ("Came", f"{ppl['came']} of {ppl['registered']} who signed up"),
                        ("Volunteers", f"{ppl['volunteers']} people, {ppl['hours']} hours"), ("Rating", f"{d['reviews']['average']} out of 5, from {d['reviews']['count']} reviews" if d["reviews"]["count"] else "")]))

    def words(*keys):
        for k in keys:
            if w[k]:
                s.extend([p(WORDS[k], pdf.H2), p(w[k])])

    def grid(title, head, rows, widths, right=()):
        if rows:
            s.extend([p(title, pdf.H2), pdf.table(head, rows, widths, right)])

    if kind != "money":
        words("objectives", "description")
        pics = []
        if e.poster and (x := db.scalar(select(Photo).where(Photo.key == e.poster))):
            pics.append((x.full, "The poster"))
        hearts = select(func.count()).select_from(PhotoMark).where(PhotoMark.photo_id == Photo.id, PhotoMark.kind == "love").scalar_subquery()
        for x in db.scalars(select(Photo).where(Photo.event_id == e.id, Photo.kind == "album", ~Photo.hidden, *album_ok()).order_by(*best_first(), hearts.desc(), Photo.id).limit(5 if kind == "full" else 3)):
            pics.append((x.full, f"{x.caption + '. ' if x.caption else ''}Photo by {x.user.name}"))
        committee = [[c["title"], c["name"], c["team"] or "Whole event"] for c in d["committee"] if c["level"] != "volunteer"]
        grid("Organising committee", ["Place", "Name", "Department"], committee, [3, 3, 2])
        grid("What was on", ["Planned", "What", "Started"], [[pdf.clock(i["planned"]), i["title"] + (f", {i['speaker']}" if i["speaker"] else ""), "Cancelled" if i["status"] == "cancelled" else pdf.clock(i["began"]) if i["began"] else "Not recorded"] for i in d["programme"]], [2, 6, 2])
        grid("Chief guests and speakers", ["Name", "From", "Part"], [[g["name"], ", ".join(x for x in (g["designation"], g["organisation"]) if x), g["part"]] for g in d["guests"]], [3, 4, 4])
        words("winners", "achievements")
    grid("Money", ["For", "Planned", "Real", "Left"], [[x["label"], pdf.money(x["planned"]), pdf.money(x["actual"]), pdf.money(x["planned"] - x["actual"])] for x in m["lines"] if x["kind"] == "expense"]
         + ([["All spending", pdf.money(m["planned"]), pdf.money(m["spent"]), pdf.money(m["planned"] - m["spent"])]] if m["planned"] or m["spent"] else []), [4, 2, 2, 2], (1, 2, 3))
    grid("Money coming in", ["From", "Expected", "Arrived"], [[x["label"], pdf.money(x["planned"]), pdf.money(x["actual"])] for x in m["lines"] if x["kind"] == "income"] + ([["Tickets and extras", "", pdf.money(m["tickets"])]] if m["tickets"] else []), [4, 2, 2], (1, 2))
    grid("By department", ["Department", "Planned", "Spent"], [[x["name"], pdf.money(x["planned"]), pdf.money(x["spent"])] for x in d.get("by_team", [])], [5, 2, 2], (1, 2))
    grid("Promises to sponsors", ["Sponsor", "Promise", "Kept"], [[x["name"], x["promise"], "Yes" if x["done"] else "Not yet"] for x in d["sponsors"]], [3, 5, 2])
    if kind != "money":
        grid("Planned and what happened", ["", "Planned", "Real", ""], [[a["name"], a["planned"], a["actual"], a["note"]] for a in autopsy(d)], [3, 2, 2, 4])
    if kind == "full":
        grid("Permissions", ["Letter", "To", "Answer"], [[x["title"], x["to"], STATES[x["status"]] + (f", {pdf.day(x['at'])}" if x["at"] else "")] for x in d["papers"]], [5, 3, 3])
        grid("Problems and how they were sorted", ["What", "Fixed by", "Took"], [[x["title"], x["fix"] or ("By hand" if x["status"] == "resolved" else "Not fixed"), f"{x['minutes']} min" if x["minutes"] is not None else ""] for x in d["problems"]], [4, 4, 1.5])
        if d["reviews"]["said"]:
            s.append(p("What people said", pdf.H2))
            s.extend(p(f"{x['stars']} out of 5: “{x['text']}”") for x in d["reviews"]["said"])
    if kind != "money":
        words("issues")
        if e.lessons:
            s.extend([p("Lessons for next year", pdf.H2), p(e.lessons)])
        words("recommendations", "commitments")
        if pics:
            s += [pdf.CondPageBreak(90 * pdf.mm), p("Photographs", pdf.H2)]
            s.extend(pdf.pictures(pics))
    if kind == "full":
        grid("Volunteers", ["Name", "Department", "Hours"], [[v["name"], ", ".join(v["teams"]), v["hours"]] for v in d["volunteers"]], [4, 4, 1.5], (2,))
    head = next((c["name"] for c in d["committee"] if c["level"] == "head"), "")
    s += [pdf.Spacer(1, 10), pdf.signatures([(head, "Event head"), ("", "Faculty coordinator"), ("", "Campus office")])]
    return pdf.page(inst, f"{TEMPLATES[kind]}, {ev['name']}", s, club=ev["club"], foot=f"{ev['name']}. Version {r.version}. Figures come from Cleo's records.")


def album_ok() -> tuple:
    return (Photo.state == "approved",)


def best_first() -> tuple:
    return (Photo.featured.desc(),)
