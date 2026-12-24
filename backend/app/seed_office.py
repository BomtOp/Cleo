"""Made-up paperwork for the demo: who holds which place, letters on their way, dates and one finished report."""
from fastapi.encoders import jsonable_encoder
from sqlalchemy import select

from .api.papers import template
from .models import CalendarEntry, Event, EventPost, EventReport, EventTeam, Institution, Paper, PaperStep, ReportVersion, Resource, User

DAY = 1440
BRANCHES = ("Computer Science", "Electrical", "Mechanical", "Design", "Physics", "Civil", "Mathematics")
YEARS = ("First year", "Second year", "Third year", "Fourth year")
# Department heads at the fest, then a few people under them.
FEST = (("AV", "Arjun", "dept_head", "Sound, projector and mics"), ("AV", "Kavya", "member", "Main stage sound"), ("Registration", "Priya", "dept_head", "Tickets, badges and the door"), ("Registration", "Rahul", "team_lead", "Runs the morning desk"),
        ("Hospitality", "Tanvi", "dept_head", "Guests, lunch and water"), ("Hospitality", "Divya", "volunteer", ""), ("Stage", "Sneha", "dept_head", "Running order and speakers"), ("Media", "Meghna", "dept_head", "Photos, film and posts"),
        ("Media", "Aditya", "team_lead", "Films the keynote"), ("Logistics", "Yash", "dept_head", "Venue, signs and pack-up"), ("Logistics", "Harsh", "volunteer", ""), ("Arena", "Vikram", "dept_head", "Robot arena and its safety"), ("Arena", "Sahil", "member", ""))


def office(b) -> None:
    db = b.db
    find = lambda slug: db.scalar(select(Event).where(Event.slug == slug))
    who = {u.name.split()[0]: u for u in db.scalars(select(User).order_by(User.id))} | {"Menon": db.scalar(select(User).where(User.campus_role == "faculty"))}
    for u in who.values():
        if not u.phone and u.email.endswith("@demo.cleo"):
            u.phone = f"+91 90000 {u.id:05}"  # not a number anyone has
            u.department = BRANCHES[u.id % 7]
            if u.campus_role == "student":
                u.roll_no, u.study_year = f"DIT{23 + u.id % 4}B{1000 + u.id}", YEARS[3 - u.id % 4]
    inst = db.get(Institution, 1)
    inst.address, inst.contact = inst.address or "1 Lake Road, Demo City 500000", inst.contact or "office@demo.cleo, +91 90000 00000"

    fest, robots, sprint = find("campus-technology-fest-2027"), find("robot-night"), find("code-sprint-2026")
    if fest:
        fest.objectives = "Show what students build, bring four clubs together, and give first-years a reason to join one."
        teams = {t.name: t for t in db.scalars(select(EventTeam).where(EventTeam.event_id == fest.id))}
        post = lambda level, person, title, team=None, does="": b.add(EventPost(event_id=fest.id, level=level, user_id=who[person].id, title=title, team_id=team, responsibilities=does))
        post("faculty", "Menon", "Faculty coordinator", does="Signs letters and approves the report")
        post("head", "Ananya", "Event head", does="Final say on the day")
        post("co_head", "Arjun", "Co-head", does="Stands in for the event head")
        for team, person, level, does in FEST:
            if team in teams:
                post(level, person, {"dept_head": f"Head, {team}", "team_lead": f"Team lead, {team}", "member": f"Member, {team}", "volunteer": f"Volunteer, {team}"}[level], teams[team].id, does)
                if level == "dept_head":
                    teams[team].lead_id = who[person].id
        for authority, days in (("principal", -9), ("hod", -8), ("facilities", -7), ("security", -5)):
            letter(b, fest, who, authority, "approved", days, "Ananya", "Approved. Keep the fire exits clear.")
        for kind, title, a, z, place in (("meeting", "Wash-up meeting", 26 * 60, 27 * 60, "Tech room"), ("rehearsal", "Prize giving walk-through", 200, 230, "Main Auditorium")):
            entry(b, kind, title, a, z, place, fest, who["Ananya"])
    if robots:
        letter(b, robots, who, "hod", "submitted", -2, "Ishita", "", decider="Menon", due=2 * DAY)
        letter(b, robots, who, "security", "revision", -3, "Ishita", "Say how many people will be in the arena at once.", due=3 * DAY)
        letter(b, robots, who, "facilities", "under_review", -2, "Ishita", "", due=4 * DAY)
        entry(b, "meeting", "Robot Night committee", 2 * DAY, 2 * DAY + 60, "Robotics lab", robots, who["Ishita"])
        entry(b, "rehearsal", "Arena trial run", 5 * DAY, 5 * DAY + 120, "Workshop Hall", robots, who["Ishita"], room="Workshop Hall")
    for kind, title, a, z in (("holiday", "Founders' Day", 9, 10), ("academic", "Mid-semester exams", 16, 21), ("academic", "Project submissions close", 27, 28)):
        start = b.t0.replace(hour=3, minute=30)
        b.add(CalendarEntry(institution_id=1, kind=kind, title=title, starts_at=start + (b.at(a * DAY) - b.t0), ends_at=start + (b.at(z * DAY) - b.t0), created_by=db.scalar(select(User.id).where(User.campus_role == "admin"))))
    if sprint:
        from .services import report

        words = {"objectives": "Give 80 students five hours, one problem and enough snacks.", "description": "Twenty teams built working answers to the same problem and showed them in three minutes each.",
                 "winners": "First: Team Overflow. Second: Null Pointers. Third: Late Submission.", "achievements": "Every team finished something that ran.", "issues": "The hall's HDMI port failed twenty minutes before the demos.",
                 "recommendations": "Carry an adapter, and book a second Wi-Fi access point.", "commitments": ""}
        at = sprint.ends_at
        b.add(EventReport(event_id=sprint.id, status="approved", words=words, remarks="Clear and honest. Thank you.", updated_by=who["Ananya"].id, updated_at=at))
        b.add(ReportVersion(event_id=sprint.id, version=1, template="full", data=jsonable_encoder({"figures": report.gather(db, sprint), "words": words, "lessons": sprint.lessons}), by_id=who["Ananya"].id, at=at))


def letter(b, e, who, authority, status, days, owner, remarks, decider=None, due=None) -> None:
    text = template(b.db, e, "letter", authority)
    p = b.add(Paper(event_id=e.id, status=status, owner_id=who[owner].id, decider_id=who[decider].id if decider else None, remarks=remarks, submitted_at=b.at(days * DAY), created_at=b.at((days - 1) * DAY),
                    decided_at=b.at((days + 1) * DAY) if status in ("approved", "revision", "rejected") else None, needed_by=b.at(due) if due else e.starts_at, **text))
    path = ["draft", "submitted"] + ([] if status == "submitted" else ["under_review"]) + ([status] if status not in ("submitted", "under_review") else [])
    for n, s in enumerate(path):
        b.add(PaperStep(paper_id=p.id, status=s, version=1, title=p.title, body=p.body, remarks=remarks if n == len(path) - 1 else "", by_id=who[owner].id, at=b.at((days - 1) * DAY + n * 500)))


def entry(b, kind, title, a, z, place, event, by, room=None) -> None:
    r = b.db.scalar(select(Resource).where(Resource.name == room)) if room else None
    b.add(CalendarEntry(institution_id=1, event_id=event.id, kind=kind, title=title, place=place, resource_id=r.id if r else None, starts_at=b.at(a), ends_at=b.at(z), created_by=by.id))
