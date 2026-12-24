"""Made-up demo data. Every person, club and event here is fictional.

Times are relative to the moment of seeding, so the fest is always "happening right now" when a judge opens it.
"""
import secrets
from base64 import b64encode
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import func, select, text, update
from sqlalchemy.orm import Session

from .core.db import Base, SessionLocal, now
from .core.security import hash_password
from .models import *
from .seed_desks import desks
from .seed_office import office
from .services.pictures import shrink

LOCK = 727001  # advisory lock: only one server seeds at a time
PASSWORD = "cleo-demo-2027"

DEMO_LOGINS = {
    "ananya@demo.cleo": "Tech Club president. Leads the fest and approves fixes.",
    "kavya@demo.cleo": "Volunteer who knows sound. The best stand-in when things break.",
    "rehan@demo.cleo": "Media Club president. Co-hosts the fest.",
    "ishita@demo.cleo": "Robotics Club president. Lends equipment to other clubs.",
    "zoya@demo.cleo": "First-year student looking for events and clubs.",
    "prof.menon@demo.cleo": "Faculty coordinator. Approves events.",
    "office@demo.cleo": "Campus office. Can override, on the record.",
}

TECH, MEDIA, ROBO = 1, 2, 3
# name, club, club role, skills (* = verified), hours free from now, interests, shared pool
PEOPLE = [
    ("Ananya Rao", TECH, "president", "Hosting", "all", "stage", True),
    ("Kavya Nair", TECH, "member", "Sound Stage", "all", "av", True),
    ("Arjun Mehta", TECH, "lead", "Sound", "all", "av", True),
    ("Rehan Qureshi", MEDIA, "president", "Camera", "all", "media", True),
    ("Ishita Bose", ROBO, "president", "Electrical safety* Stage", "all", "arena", True),
    ("Dev Patel", ROBO, "member", "Sound", "all", "arena", True),
    ("Farhan Ali", TECH, "member", "Sound Hosting", "all", "", True),
    ("Sneha Reddy", TECH, "member", "Stage Hosting", "all", "stage", True),
    ("Tanvi Joshi", TECH, "member", "Hosting", "all", "hospitality", True),
    ("Rahul Verma", TECH, "member", "", "all", "registration", False),
    ("Priya Das", TECH, "member", "", "all", "registration", True),
    ("Karan Singh", TECH, "member", "", "short", "logistics", False),
    ("Meghna Pillai", MEDIA, "lead", "Camera", "all", "media", True),
    ("Aditya Kulkarni", MEDIA, "member", "Camera", "all", "media", False),
    ("Fatima Sheikh", MEDIA, "member", "Camera Hosting", "short", "media", True),
    ("Joel Thomas", MEDIA, "member", "", "all", "", True),
    ("Lakshmi Iyer", MEDIA, "member", "Sound", "late", "av", True),
    ("Vikram Shetty", ROBO, "lead", "Electrical safety*", "all", "arena", True),
    ("Neha Gupta", ROBO, "member", "Electrical safety", "all", "arena", True),
    ("Sahil Khan", ROBO, "member", "", "all", "arena", False),
    ("Ritika Sen", ROBO, "member", "Stage", "all", "", True),
    ("Harsh Agarwal", ROBO, "member", "", "all", "logistics", True),
    ("Divya Menon", TECH, "member", "", "all", "hospitality", True),
    ("Yash Thakur", TECH, "member", "", "all", "logistics", True),
    ("Pooja Chawla", MEDIA, "member", "", "late", "", True),
    ("Zoya Fernandes", None, None, "", "all", "", False),
    ("Nikhil Raj", None, None, "", "all", "", True),
    ("Sara Mathew", None, None, "Stage", "all", "", True),
]


def email_for(name: str) -> str:
    return f"{name.split()[0].lower()}@demo.cleo"


# What the campus sees about each club, and one piece of news for everyone.
ABOUT = {
    "Tech Club": ("Workshops, side projects and one big fest a year. Bring an idea or join someone else's. Beginners get a buddy for the first month.",
                  "Tuesdays, 6 PM, Tech room", "Fest volunteers get lunch", "Turn up at the registration desk and we'll find you something to do."),
    "Media Club": ("We film, photograph and edit what happens on campus. Borrow a camera on your first day; we'll teach you the rest.",
                   "Wednesdays, 5 PM, Media room", "Fest photos go up tomorrow", "Want one taken down? Ask us and it's gone the same day."),
    "Robotics Club": ("We design, build and occasionally rebuild robots. Mechanical, electrical and code people all needed.",
                      "Fridays, 6 PM, Robotics lab", "Open bench this Friday", "Bring something broken. We'll try to fix it together."),
}
# name, tagline, colour, about, when they meet, president, other members, joining notice, news
MORE_CLUBS = [
    ("Dance Crew", "Every style, no auditions", "purple", "Hip hop, Bharatanatyam and whatever you grew up dancing to. We put on two shows a year and practise all the time.",
     "Mondays and Thursdays, 7 PM, Student centre", "Aisha Kapoor", ["Rohan Pillai", "Esha Dutta", "Trisha Paul"],
     "Dancers for the spring show", ("Spring show theme picked", "It's trains. Costumes from the back of your cupboard are welcome.")),
    ("Music Society", "Loud on Fridays, quiet on Sundays", "yellow", "Bands, a choir and an open mic every month. We have a practice room, two guitars and a drum kit you can book.",
     "Fridays, 8 PM, Practice room", "Mihir Desai", ["Nandini Rao", "Kabir Anand"], None, ("Open mic sign-ups are open", "Eight slots, two songs each. First time on stage? Go early in the list.")),
    ("Literary Circle", "Books, debate and bad poetry", "pink", "A reading group, a debate team and a magazine that comes out when it's ready.",
     "Sundays, 4 PM, Library lawn", "Leela Krishnan", ["Omkar Joshi", "Hina Shaikh"], "Writers and editors for the magazine", ("This month's book", "A short one, so there's no excuse. Copies are at the library desk.")),
    ("Startup Cell", "From idea to first customer", "cyan", "Founders, builders and people who like talking to customers. We run a monthly pitch night and help you find a co-founder.",
     "Thursdays, 6 PM, Seminar Hall", "Varun Malhotra", ["Jaya Nambiar", "Gautam Sethi"], None, ("Pitch night needs an audience", "Come and ask hard questions. Snacks for the best one.")),
    ("Outdoor Club", "Trails, tents and early starts", "orange", "Weekend treks for every level, and a kit room with tents and sleeping bags to borrow.",
     "Wednesdays, 7 PM, Main gate", "Ishaan Bhat", ["Kunal Mitra", "Sana Rizvi", "Pranav Hegde"], "Trek leads", ("Bring water on Sunday", "Two litres each. The stream on the ridge trail is dry.")),
]
KNOWN = (  # what the fest's organisers have already answered
    ("Will food be provided?", "Yes. Lunch on the lawn is included with your ticket, and there's a marked vegan tray. Snacks after that are on you."),
    ("Is there going to be a DJ night?", "No DJ this time. The day ends with the prize giving. Music Society's Open Mic Night is in two days if you want loud."),
    ("What is the dress code?", "Wear what you like. Closed shoes if you're going into the robot arena."),
    ("Is accommodation available?", "Not for this one, it's a single day. If you're coming from another college, ask at the help desk about guest rooms."),
    ("Is there a bus or shuttle?", "The usual campus shuttle runs all day and stops at the main gate, two minutes from the auditorium."))
IDEAS = {  # event: the question, then ideas as text, who had it, and how many people swiped right and left
    "campus-technology-fest-2027": ("What should next year's fest have?", (
        ("A quiet room to sit in for ten minutes", "Sara", 19, 2), ("Let us borrow a laptop for workshops", "Nikhil", 15, 4), ("Midnight hackathon with free chai", "Yash", 21, 1),
        ("Alumni who failed at something, telling us how", "Hina", 12, 5), ("Human vs robot tug of war", "Dev", 17, 6), ("Longer lunch break", "Pooja", 9, 8))),
    "open-mic-night": ("What do you want on the night?", (
        ("One song everyone sings together", "Neha", 16, 2), ("A slot for bad poetry", "Hina", 13, 3), ("Comedy between the bands", "Omkar", 11, 3),
        ("Someone to teach three chords before it starts", "Divya", 8, 1), ("Shorter gaps between acts", "Nikhil", 6, 2))),
    "robot-night": ("Which match do you want to see?", (
        ("Sumo with robots built that afternoon", "Dev", 14, 2), ("Robot dance-off, judged by applause", "Aisha", 12, 4), ("Let first years drive one", "Sara", 15, 0)))}
REVIEWS = {
    "code-sprint-2026": (("Sara", 5, "First hackathon where someone explained things to me. Mentors stayed all night.", ""),
                         ("Nikhil", 4, "Great problems. The Wi-Fi gave up at 2 AM.", "Fair. We've booked a second access point for the next one."),
                         ("Neha", 5, "", ""), ("Pooja", 3, "Too few plug points for the number of laptops.", "")),
    "autumn-showcase": (("Nikhil", 5, "The group number after the power cut, by torchlight, was the best thing I saw this year.", ""),
                        ("Sara", 4, "Brilliant dancing. Started forty minutes late.", "Sorry. We're building the stage the night before from now on."), ("Joel", 4, "", "")),
    "freshers-jam": (("Sara", 5, "Nobody was good and it was perfect.", ""), ("Yash", 4, "Loud in the best way.", ""), ("Divya", 4, "", ""))}
SAMPLES = Path(__file__).parent / "samples"  # our own drawings, standing in for photos
BRING = {
    "campus-technology-fest-2027": ["College ID", "Your ticket on your phone", "Water bottle", "Laptop, if you're in the workshop", "A charger you don't mind sharing"],
    "robot-night": ["A robot, or just curiosity", "Closed shoes", "College ID"],
    "open-mic-night": ["Your ticket", "Your instrument, if you're playing", "A friend who claps loudly"],
    "ridge-trail-sunrise": ["Two litres of water", "Shoes with grip", "A torch", "A light jacket", "Something to eat at the top"],
    "pitch-night": ["A hard question", "College ID"],
    "the-big-debate": ["An open mind", "A notebook"],
}
_look = lambda skin, hair, hc, top, extra="", glasses=False: {
    "skin": skin, "hair": hair, "hc": hc, "top": top, "legs": "#3B3355", "glasses": glasses, "extra": extra}
LOOKS = {
    "Kavya": _look("#A9683F", "long", "#231A16", "#FFD23F", "headphones"), "Rehan": _look("#C98D62", "short", "#4A2E1E", "#8B5CF6", "shades"),
    "Zoya": _look("#E8B48C", "puffs", "#A0522D", "#2FB574", "flower"), "Mihir": _look("#C98D62", "spikes", "#27A8FF", "#FF6FB1"),
    "Aisha": _look("#8A5434", "bun", "#231A16", "#FF6FB1", "bandana"), "Ishaan": _look("#F0C49A", "curls", "#4A2E1E", "#2FB574", "cap"),
}


class Builder:
    def __init__(self, db: Session):
        self.db, self.t0 = db, now().replace(second=0, microsecond=0)
        self.users: dict[str, User] = {}
        self.skills: dict[str, Skill] = {}

    def at(self, minutes: float) -> datetime:
        return self.t0 + timedelta(minutes=minutes)

    def add(self, *rows):
        self.db.add_all(rows)
        self.db.flush()
        return rows[0]

    def log(self, event, kind, row, to, summary, minutes, actor=None, before=None, cause=None):
        """Seeded history gets seeded times, so the replay reads like a real day."""
        self.db.add(StateTransition(
            event_id=event.id, entity_type=kind, entity_id=row.id, from_state=before, to_state=to, summary=summary,
            at=self.at(minutes), actor_id=self.users[actor].id if actor else None, correlation_id=cause))
        self.db.flush()

    def people(self):
        db_hash = hash_password(PASSWORD)  # one hash for all: these accounts are public anyway
        self.add(Institution(name="Demo Institute of Technology"))
        for name, check in (("Sound", False), ("Camera", False), ("Stage", False), ("Hosting", False),
                            ("Electrical safety", True)):
            self.skills[name] = self.add(Skill(name=name, needs_verification=check))
        clubs = [("Tech Club", "We build things and show them off", "cyan"),
                 ("Media Club", "If it happened, we filmed it", "pink"),
                 ("Robotics Club", "Things that move and sometimes explode", "orange")]
        for name, tagline, colour in clubs:
            self.add(Club(institution_id=1, name=name, tagline=tagline, colour=colour))
        for name, club, role, skills, free, interests, pool in PEOPLE:
            u = self.add(User(institution_id=1, name=name, email=email_for(name), password_hash=db_hash,
                              interests=interests.split(), shared_pool=pool))
            self.users[name.split()[0]] = u
            for s in self.skills:
                if s in skills:
                    self.add(UserSkill(user_id=u.id, skill_id=self.skills[s].id,
                                       verified_by=1 if f"{s}*" in skills else None))
            start, end = {"all": (-720, 12000), "short": (-300, 120), "late": (180, 12000)}[free]
            self.add(Availability(user_id=u.id, starts_at=self.at(start), ends_at=self.at(end)))
            if club:
                self.add(ClubMembership(club_id=club, user_id=u.id, role=role))
        for key, name, mail, role in (("Menon", "Prof. S. Menon", "prof.menon@demo.cleo", "faculty"),
                                      ("Office", "Campus Office", "office@demo.cleo", "admin")):
            self.users[key] = self.add(User(institution_id=1, name=name, email=mail, campus_role=role,
                                            password_hash=db_hash))
        year = self.t0.year
        for club, roles in ((TECH, [("President", "Ananya"), ("Events lead", "Arjun")]),
                            (MEDIA, [("President", "Rehan"), ("Editor", "Meghna")]),
                            (ROBO, [("President", "Ishita"), ("Safety lead", "Vikram")])):
            c = self.add(Committee(club_id=club, label=f"{year}-{(year + 1) % 100}",
                                   starts_on=self.at(-60 * 24 * 150).date()))
            for title, who in roles:
                self.add(CommitteeRole(committee_id=c.id, title=title, user_id=self.users[who].id,
                                       responsibilities={"President": "Final say on events, budget and people",
                                                         "Safety lead": "Signs off every arena and battery"}.get(title, "")))

    def things(self):
        R = lambda **k: self.add(Resource(institution_id=1, **k))
        self.r = {
            "main": R(kind="venue", category="hall", name="Main Auditorium", capacity=400, location="Central block"),
            "open": R(kind="venue", category="hall", name="Open-air Theatre", capacity=500, location="Lake side"),
            "seminar": R(kind="venue", category="hall", name="Seminar Hall", capacity=150, location="Academic block"),
            "workshop": R(kind="venue", category="workshop", name="Workshop Hall", capacity=120, location="Engineering block"),
            "pa": R(kind="equipment", category="sound_system", name="Main sound system", location="Central block"),
            "pa2": R(kind="equipment", category="sound_system", name="Robotics sound system", owner_club_id=ROBO, location="Robotics lab"),
            "pa3": R(kind="equipment", category="sound_system", name="Portable sound system", location="Student office"),
            "cam": R(kind="equipment", category="camera_kit", name="Camera kit 1", owner_club_id=MEDIA, location="Media room"),
            "cam2": R(kind="equipment", category="camera_kit", name="Camera kit 2", owner_club_id=MEDIA, location="Media room"),
            "proj": R(kind="equipment", category="projector", name="Projector", owner_club_id=TECH, location="Tech room"),
        }
        self.add(Custody(resource_id=self.r["proj"].id, holder_id=self.users["Karan"].id, due_at=self.at(-60 * 20)))

    def event(self, club, name, slug, status, start, end, lead, **kw):
        e = self.add(Event(institution_id=1, club_id=club, name=name, slug=slug, status=status,
                           starts_at=self.at(start), ends_at=self.at(end), created_by=self.users[lead].id, **kw))
        self.add(EventClub(event_id=e.id, club_id=club, can_edit=True),
                 EventMember(event_id=e.id, user_id=self.users[lead].id, role="lead"))
        self.log(e, "event", e, "draft", f"{self.users[lead].name} started planning {name}", min(start, 0) - 9000, lead)
        return e

    def task(self, e, teams, title, team, start, length, status="ready", crit="normal", skill=None, people=1, crew_=(),
             kind="task", micro=False, desc="", late=0):
        if team not in teams:
            teams[team] = self.add(EventTeam(event_id=e.id, name=team))
        done = status == "completed"
        t = self.add(Task(event_id=e.id, team_id=teams[team].id, title=title, starts_at=self.at(start),
                          ends_at=self.at(start + length), status=status, criticality=crit, people_needed=people,
                          skill_id=self.skills[skill].id if skill else None, kind=kind, is_micro=micro, description=desc,
                          completed_at=self.at(start + length + late) if done else None))
        planned = min(start, 0) - 4000
        lead = next(k for k, u in self.users.items() if u.id == e.created_by)
        self.log(e, "task", t, "ready", f"Added “{title}”", planned, lead)
        for who in crew_:
            u = self.users[who]
            a_status = {"completed": "completed", "in_progress": "active"}.get(status, "accepted")
            a = self.add(Assignment(task_id=t.id, user_id=u.id, starts_at=t.starts_at, ends_at=t.ends_at,
                                    status=a_status, action_token=secrets.token_urlsafe(18),
                                    checked_in_at=t.starts_at if a_status != "accepted" else None))
            self.log(e, "assignment", a, "accepted", f"{u.name} said yes to “{title}”", planned + 600, who, "offered")
        if status not in ("ready",):
            when = {"completed": start + length + late, "in_progress": start}.get(status, planned + 700)
            text_ = {"completed": "is done", "in_progress": "started", "accepted": "has everyone it needs",
                     "assigned": "is waiting for people to answer"}[status]
            self.log(e, "task", t, status, f"“{title}” {text_}", when, crew_[0] if crew_ and done else None, "ready")
        return t

    def link(self, after, *before, soft=()):
        for b in before:
            self.add(TaskDependency(task_id=after.id, depends_on_id=b.id))
        for b in soft:
            self.add(TaskDependency(task_id=after.id, depends_on_id=b.id, kind="soft"))

    def fest(self):
        e = self.event(TECH, "Campus Technology Fest 2027", "campus-technology-fest-2027", "live", -90, 390, "Ananya",
                       capacity=350, summary="One day of talks, robots and things students built. Everyone's welcome.")
        self.db.add_all([EventClub(event_id=e.id, club_id=MEDIA, can_edit=True), EventClub(event_id=e.id, club_id=ROBO),
                         EventMember(event_id=e.id, user_id=self.users["Arjun"].id)])
        for step, (role, who) in enumerate((("faculty", "Menon"), ("admin", "Office")), 1):
            self.add(Approval(event_id=e.id, step=step, approver_role=role, status="approved",
                              decided_by=self.users[who].id, decided_at=self.at(-6000 + step), reason="Safety plan looks good"))
        for n, (to, was, said) in enumerate((("proposed", "draft", "was sent for approval"),
                                             ("approved", "proposed", "is approved"), ("live", "approved", "is live"))):
            self.log(e, "event", e, to, f"{e.name} {said}", (-7000, -5900, -90)[n], "Menon" if to == "approved" else "Ananya", was)
        T, k = {}, lambda *a, **kw: self.task(e, T, *a, **kw)
        order = k("Confirm the lunch order", "Hospitality", -700, 30, "completed", "high", crew_=["Tanvi"])
        opened = k("Open and check the venue", "Logistics", -300, 60, "completed", "high", people=2, crew_=["Karan", "Yash"])
        desk = k("Set up the registration desk", "Registration", -150, 45, "completed", "high", crew_=["Rahul"])
        gate = k("Run the registration desk", "Registration", -90, 270, "in_progress", "high", people=2, crew_=["Rahul", "Priya"])
        sound = k("Set up main stage sound", "AV", -180, 60, "completed", "high", "Sound", 2, ["Arjun", "Kavya"])
        test = k("Test main stage sound", "AV", 20, 30, "accepted", "critical", "Sound", 1, ["Arjun"],
                 desc="Check both mics, the laptop feed and the back speakers.")
        meet = k("Meet the keynote speaker", "Hospitality", 15, 35, "accepted", "high", "Hosting", 1, ["Tanvi"],
                 desc="Pick up from the main gate, water and green room ready.")
        rehearse = k("Speaker rehearsal", "Stage", 55, 25, "accepted", "high", "Stage", 1, ["Sneha"])
        cams = k("Set up cameras", "Media", 10, 50, "accepted", "normal", "Camera", 1, ["Meghna"])
        ready = k("Main stage ready", "Stage", 82, 8, "ready", "critical", people=0, kind="milestone")
        film = k("Film the keynote", "Media", 90, 65, "accepted", "normal", "Camera", 1, ["Aditya"])
        safety = k("Arena safety check", "Arena", 60, 40, "accepted", "critical", "Electrical safety", 1, ["Vikram"],
                   desc="Batteries, barriers and the emergency stop.")
        arena = k("Run the robot arena", "Arena", 110, 120, "accepted", "high", people=2, crew_=["Sahil", "Harsh"])
        badges = k("Refill badges and lanyards", "Registration", 10, 60, "accepted", "low", crew_=["Farhan"])
        k("Put up direction signs", "Logistics", 30, 30, "ready", "low", micro=True,
          desc="Six signs from the gate to the auditorium. Tape is at the desk.")
        k("Show visitors around", "Hospitality", 60, 60, "ready", "low", people=2, micro=True)
        lunch = k("Serve lunch", "Hospitality", 100, 90, "assigned", "normal", people=3, crew_=["Divya", "Joel"])
        pack = k("Pack up and hand back the hall", "Logistics", 390, 60, "assigned", "normal", people=4, crew_=["Yash"])
        for after, before, soft in ((desk, [opened], []), (gate, [desk], []), (sound, [opened], []), (test, [sound], []),
                                    (rehearse, [test], [meet]), (ready, [rehearse, cams], []), (film, [ready], []),
                                    (arena, [safety], []), (lunch, [order], []), (pack, [film, arena], []), (badges, [desk], [])):
            self.link(after, *before, soft=soft)

        B = lambda r, s, x, t=None: self.add(Booking(resource_id=self.r[r].id, event_id=e.id, starts_at=self.at(s),
                                                     ends_at=self.at(x), task_id=t.id if t else None,
                                                     requested_by=self.users["Ananya"].id))
        for args in (("main", -300, 300, rehearse), ("workshop", 50, 240, arena), ("pa", -200, 300, test), ("cam", 0, 160, cams)):
            self.log(e, "booking", B(*args), "confirmed", f"Booked {self.r[args[0]].name}", -5000, "Ananya")
        run = lambda title, venue, s, x, speaker="", status="scheduled", t=None: self.add(RunItem(
            event_id=e.id, title=title, resource_id=self.r[venue].id, starts_at=self.at(s), ends_at=self.at(x), speaker=speaker,
            status=status, task_id=t.id if t else None))
        run("Welcome", "main", -80, -60, "Ananya Rao", "done")
        run("Lightning talks", "main", -50, 12, "", "live")
        run("Keynote: Software for a billion people", "main", 95, 145, "Dr. Meera Krishnan", t=ready)
        run("Panel: Students who ship", "main", 160, 205, "Four student founders")
        run("Robot arena qualifiers", "workshop", 110, 230, "", t=safety)
        run("Prize giving", "main", 240, 265)
        for name, kind, x, y, w, h, r, cap, count in (
            ("Main Auditorium", "stage", 36, 8, 38, 30, "main", 400, 180), ("Workshop Hall", "stage", 4, 48, 30, 26, "workshop", 120, 25),
            ("Main gate", "gate", 44, 82, 18, 12, None, 80, 34), ("Registration", "desk", 44, 60, 18, 12, None, None, None),
            ("Lunch lawn", "food", 74, 52, 22, 22, None, 200, 12), ("Help desk", "help", 6, 14, 16, 12, None, None, None)):
            self.add(Zone(event_id=e.id, name=name, kind=kind, x=x, y=y, w=w, h=h, resource_id=self.r[r].id if r else None,
                          crowd_capacity=cap, crowd_count=count, crowd_reported_at=self.at(-12) if count else None,
                          crowd_reported_by=self.users["Priya"].id if count else None))
        for title, l, i, plan in (("Rain floods the lunch lawn", 2, 4, "Move lunch to the mess foyer. Keys are with the campus office."),
                                  ("Keynote speaker is late", 3, 4, "Run the panel first."),
                                  ("Arena battery fire", 1, 5, "Sand buckets at both corners. Vikram stops the match.")):
            self.add(Risk(event_id=e.id, title=title, likelihood=l, impact=i, fallback=plan))
        sponsor = self.add(Contact(club_id=TECH, kind="sponsor", name="Nimbus Labs (fictional)", reach="partners@nimbus.example",
                                   notes="Paid on time last year. Wants the logo on the stage screen."))
        caterer = self.add(Contact(club_id=TECH, kind="vendor", name="Green Leaf Catering (fictional)", reach="orders@greenleaf.example",
                                   notes="Needs the final count two days before.", shared=True))
        self.add(Contact(club_id=MEDIA, kind="vendor", name="FlashFrame Rentals (fictional)", reach="desk@flashframe.example",
                         notes="Ask for the student rate.", shared=True))
        for kind, label, plan, real, c in (("income", "Nimbus Labs sponsorship", 60000, 60000, sponsor), ("income", "Student council grant", 40000, 40000, None),
                                           ("expense", "Lunch", 45000, 43500, caterer), ("expense", "Stage and lights", 30000, 32000, None),
                                           ("expense", "Prizes", 15000, 0, None)):
            self.add(BudgetLine(event_id=e.id, kind=kind, label=label, planned=plan, actual=real, contact_id=c.id if c else None))
        self.add(SponsorDeliverable(event_id=e.id, contact_id=sponsor.id, title="Logo on the stage screen", due_at=self.at(80)),
                 SponsorDeliverable(event_id=e.id, contact_id=sponsor.id, title="Post with event photos", due_at=self.at(60 * 48)))
        for name in ("Nikhil", "Sara", "Ritika", "Neha", "Pooja", "Fatima", "Lakshmi", "Dev"):
            self.add(Registration(event_id=e.id, user_id=self.users[name].id, ticket_code=secrets.token_urlsafe(9),
                                  checked_in_at=self.at(-70) if name in ("Nikhil", "Sara", "Ritika") else None))

    def past(self):
        """Two finished events give the club something to remember."""
        for n, (name, slug, days, lates, lesson) in enumerate((
                ("Code Sprint 2025", "code-sprint-2025", -330, (0, 25, 40, 0, 0), "Order extension cords a week early."),
                ("Code Sprint 2026", "code-sprint-2026", -120, (5, 35, 20, 0, 10),
                 "Test the projector the evening before. The hall's HDMI port is loose, so carry an adapter."))):
            s = days * 1440
            e = self.event(TECH, name, slug, "closed", s, s + 300, "Ananya", capacity=80, summary="Five hours, one problem, many snacks.",
                           lessons=lesson, registration_open=False)
            T, k = {}, lambda *a, **kw: self.task(e, T, *a, **kw)
            a = k("Open and check the venue", "Logistics", s - 180, 30, "completed", crew_=["Yash"], late=lates[0])
            b = k("Set up projector and sound", "AV", s - 120, 45, "completed", "high", "Sound", crew_=["Kavya"], late=lates[1])
            c = k("Test projector and sound", "AV", s - 60, 20, "completed", "critical", "Sound", crew_=["Arjun"], late=lates[2])
            d = k("Run the registration desk", "Registration", s - 45, 90, "completed", "high", crew_=["Priya"], late=lates[3])
            f = k("Serve snacks", "Hospitality", s + 120, 40, "completed", crew_=["Divya"], late=lates[4])
            k("Pack up", "Logistics", s + 300, 45, "completed", crew_=["Yash", "Karan"], people=2)
            self.link(b, a), self.link(c, b), self.link(d, a), self.link(f, a)
            if n:
                i = self.add(Incident(event_id=e.id, kind="equipment_down", title="Projector stopped working", severity="high",
                                      status="resolved", reporter_id=self.users["Kavya"].id, owner_id=self.users["Ananya"].id, task_id=c.id,
                                      description="No signal from the hall's HDMI port.", created_at=self.at(s - 55), resolved_at=self.at(s - 30)))
                self.add(RecoveryPlan(incident_id=i.id, rank=1, title="Use the Media Club projector instead", status="completed",
                                      reasons=["Free for the whole time"], tradeoffs=["Its club has to say yes first"], snapshot={"graph": 1},
                                      decided_by=self.users["Ananya"].id, decided_at=self.at(s - 45)))
                for m, to, was, said in ((-55, "reported", None, "Problem reported: Projector stopped working"),
                                         (-45, "recovering", "reported", "Fixing it: Use the Media Club projector instead"),
                                         (-30, "resolved", "recovering", "Fixed: Projector stopped working")):
                    self.log(e, "incident", i, to, said, s + m, "Ananya", was, f"incident:{i.id}")
            self.log(e, "event", e, "closed", f"{name} is closed", s + 400, "Ananya", "wrap_up")
            self.last = e

    def others(self):
        day = 1440
        r = self.event(ROBO, "Robot Night", "robot-night", "approved", 6 * day, 6 * day + 240, "Ishita", capacity=3,
                       summary="Bring a robot or borrow one of ours. Only a few seats at the bench.")
        T = {}
        a = self.task(r, T, "Charge and check batteries", "Arena", 6 * day - 120, 60, "ready", "critical", "Electrical safety")
        self.link(self.task(r, T, "Referee the matches", "Arena", 6 * day, 200, "ready", "high", people=2), a)
        self.add(Booking(resource_id=self.r["workshop"].id, event_id=r.id, starts_at=self.at(6 * day - 120), ends_at=self.at(6 * day + 300),
                         requested_by=self.users["Ishita"].id))
        for name in ("Nikhil", "Sara", "Kavya"):  # full on purpose, so the next person joins the waitlist
            self.add(Registration(event_id=r.id, user_id=self.users[name].id, ticket_code=secrets.token_urlsafe(9)))
        m = self.event(MEDIA, "Campus Photo Walk", "campus-photo-walk", "proposed", 9 * day, 9 * day + 180, "Rehan", capacity=40,
                       summary="Two hours, one lens, golden light. Ends with a small exhibition.")
        T = {}
        self.link(self.task(m, T, "Lead the walk", "Media", 9 * day, 120, "ready", "high", "Camera", 2),
                  self.task(m, T, "Plan the route", "Media", 8 * day, 60, "ready", "high"))
        planning_approvals = Approval(event_id=m.id, step=1, approver_role="faculty")
        self.add(planning_approvals)
        self.log(m, "event", m, "proposed", f"{m.name} was sent for approval", -300, "Rehan", "draft")

    def club_life(self):
        for club, title, status, who, due in ((TECH, "Renew the domain for the club site", "todo", "Arjun", 3000), (TECH, "Collect reimbursements", "doing", "Tanvi", 5000),
                                              (TECH, "Order new lanyards", "done", "Rahul", -2000), (MEDIA, "Edit the freshers video", "doing", "Meghna", 2000),
                                              (ROBO, "Replace the arena barrier", "todo", "Sahil", 7000)):
            self.add(ClubTask(club_id=club, title=title, status=status, assignee_id=self.users[who].id, due_at=self.at(due)))
        self.add(Announcement(club_id=TECH, author_id=self.users["Ananya"].id, title="Fest day!", created_at=self.at(-400),
                              body="Check your shift in Cleo before you come. If you can't make it, say so there and we'll find someone."))
        d = self.add(RecruitmentDrive(club_id=TECH, title="Join the AV crew", closes_at=self.at(60 * 24 * 7),
                                      description="No experience needed. We'll teach you to run a sound desk.",
                                      questions=["Why AV?", "Which evenings are you free?"]))
        self.add(Application(drive_id=d.id, user_id=self.users["Nikhil"].id,
                             answers=["I like knowing what all the knobs do.", "Tuesday and Thursday"]))
        self.add(Notification(user_id=self.users["Kavya"].id, title="Welcome to fest day", body="You're on standby for sound.",
                              link="/me", event_id=1, email_status="skipped"))


    def campus(self):
        """The rest of the campus. Works on an existing sample database too, so it only looks things up by name."""
        def clock(days, hour):  # minutes from now to that hour in India
            there = (self.t0 + timedelta(days=days)).astimezone(timezone(timedelta(hours=5, minutes=30)))
            return (there.replace(hour=hour, minute=0) - self.t0).total_seconds() / 60

        day, year = 1440, self.t0.year
        self.users |= {u.name.split()[0]: u for u in self.db.scalars(select(User).where(User.institution_id == 1))}
        clubs = {c.name: c for c in self.db.scalars(select(Club))}
        for name, (about, meets, title, body) in ABOUT.items():
            club = clubs[name]
            club.about, club.meets = about, meets
            head = self.db.scalar(select(ClubMembership.user_id).where(
                ClubMembership.club_id == club.id, ClubMembership.role == "president").limit(1))
            if head:
                self.add(Announcement(club_id=club.id, author_id=head, title=title, body=body, is_public=True, created_at=self.at(-900 - 700 * club.id)))
        secret = hash_password(PASSWORD)
        made = {}
        for n, (name, tagline, colour, about, meets, head, others, drive, (title, body)) in enumerate(MORE_CLUBS):
            club = made[name] = self.add(Club(institution_id=1, name=name, tagline=tagline, colour=colour, about=about, meets=meets))
            for i, who in enumerate([head, *others]):
                u = self.users[who.split()[0]] = self.add(User(institution_id=1, name=who, email=email_for(who), password_hash=secret))
                self.add(ClubMembership(club_id=club.id, user_id=u.id, role=("president", "lead")[i] if i < 2 else "member"))
            c = self.add(Committee(club_id=club.id, label=f"{year}-{(year + 1) % 100}", starts_on=self.at(-150 * day).date()))
            for role, who in (("President", head), ("Events lead", others[0])):
                self.add(CommitteeRole(committee_id=c.id, title=role, user_id=self.users[who.split()[0]].id))
            self.add(Announcement(club_id=club.id, author_id=self.users[head.split()[0]].id, title=title, body=body, is_public=True,
                                  created_at=self.at(-1500 - 1100 * n)))
            if drive:
                self.add(RecruitmentDrive(club_id=club.id, title=drive, closes_at=self.at((8 + n) * day),
                                          description="No experience needed.", questions=["What would you like to do with us?"]))
        coming = (("Music Society", "Open Mic Night", "open-mic-night", (2, 19), 150, "Mihir", 120, "Eight acts, one microphone. Come to play or come to clap.", "Nikhil Sara Neha Divya"),
                  ("Outdoor Club", "Ridge Trail Sunrise", "ridge-trail-sunrise", (4, 5), 240, "Ishaan", 25, "An easy five kilometres, back in time for breakfast.", "Sara Dev Pooja"),
                  ("Startup Cell", "Pitch Night", "pitch-night", (7, 18), 120, "Varun", 80, "Six ideas, three minutes each, honest questions.", "Nikhil Yash"),
                  ("Literary Circle", "The Big Debate", "the-big-debate", (11, 16), 120, "Leela", 150, "This house would ban group projects.", "Hina Tanvi Joel"))
        for club, name, slug, at, length, lead, seats, about, going in coming:
            start = clock(*at)
            e = self.event(made[club].id, name, slug, "approved", start, start + length, lead, capacity=seats, summary=about)
            teams = {}
            first = self.task(e, teams, "Set up the space", "Logistics", start - 90, 60, "ready", "high", people=2)
            self.link(self.task(e, teams, "Welcome people in", "Registration", start - 20, 60, "ready", people=1), first)
            for who in going.split():
                self.add(Registration(event_id=e.id, user_id=self.users[who].id, ticket_code=secrets.token_urlsafe(9)))
        for club, name, slug, days, lead, about in (
                ("Dance Crew", "Autumn Showcase", "autumn-showcase", -70, "Aisha", "Nine dances and one power cut."),
                ("Music Society", "Freshers Jam", "freshers-jam", -110, "Mihir", "Anyone who could hold an instrument got a turn.")):
            start = clock(days, 18)
            e = self.event(made[club].id, name, slug, "closed", start, start + 150, lead, capacity=200, summary=about,
                           registration_open=False)
            self.log(e, "event", e, "closed", f"{name} is closed", start + 300, lead, "wrap_up")

    def together(self):
        """Posters, the album, chat, help and squads. Looks things up by name, so it also works on older sample data."""
        self.users |= {u.name.split()[0]: u for u in self.db.scalars(select(User).where(User.institution_id == 1))}
        events = {e.slug: e for e in self.db.scalars(select(Event))}
        self.add(Helpline(institution_id=1, label="National emergency number", phone="112"),
                 Helpline(institution_id=1, label="Campus health centre (sample)", phone="00000 00101"),
                 Helpline(institution_id=1, label="Campus security, day and night (sample)", phone="00000 00102"),
                 Helpline(institution_id=1, label="Someone to talk to (sample)", phone="00000 00103"))
        for slug, things in BRING.items():
            if slug in events:
                events[slug].bring = things
        for who, look in LOOKS.items():
            if who in self.users:
                self.users[who].look = look
        fest = events.get("campus-technology-fest-2027")
        if fest is None or "Priya" not in self.users:
            return
        who = lambda name: self.users[name].id
        self.add(Helpline(institution_id=1, event_id=fest.id, label="Fest help desk (sample)", phone="00000 00104"))
        fest.poster = self.photo(fest, "fest", "Ananya", kind="poster").key
        shots = [self.photo(fest, *shot, at=-75 + 11 * n) for n, shot in enumerate((
            ("desk", "Priya", "First in line, before the coffee"), ("stage", "Meghna", "Front row for the welcome"),
            ("robot", "Nikhil", "It waved back. I'm fine."), ("lunch", "Joel", "Asked nicely. Got two samosas."),
            ("selfie", "Sara", "Found my squad"), ("crowd", "Ritika", "Lightning talks got loud")))]
        for n, p in enumerate(shots):
            self.db.add_all([PhotoMark(photo_id=p.id, user_id=u, kind="love") for u in list(range(2, 30))[: (n * 7) % 17 + 3]])
        for name, text_, ago, check in (
                ("Ananya", "Doors are open. Shout here if anything looks off.", 88, False), ("Priya", "Desk is good. Badges for A to M are going fast.", 70, False),
                ("Farhan", "I have the spare lanyards, bringing them over.", 66, False), ("Arjun", "Everything OK where you are?", 24, True),
                ("Kavya", "Sound is clean up front. I'm free if you need hands.", 21, False)):
            m = self.add(ChatMessage(event_id=fest.id, user_id=who(name), text=text_, is_check=check, created_at=self.at(-ago)))
            if check:
                self.db.add_all([ChatAnswer(message_id=m.id, user_id=who(x), ok=x != "Rahul") for x in ("Kavya", "Priya", "Farhan", "Rahul", "Meghna")])
        self.add(Complaint(event_id=fest.id, about="crowd", text="The queue by the main gate blocks the ramp. Can someone move it?", created_at=self.at(-40)),
                 Complaint(event_id=fest.id, user_id=who("Sara"), about="food", text="No vegan option at the snack table.", status="sorted",
                           reply="Sorry about that. There's a marked tray at the left end now.", created_at=self.at(-55)))
        for name, meet, people in (("Front row people", "Left side of the stage, five minutes before the keynote", ["Sara", "Ritika"]),
                                   ("First timers", "Under the clock by registration", ["Nikhil", "Neha", "Pooja"])):
            squad = self.add(Squad(event_id=fest.id, name=name, meet=meet))
            self.db.add_all([SquadMember(event_id=fest.id, squad_id=squad.id, user_id=who(x)) for x in people])
        for item in self.db.scalars(select(RunItem).where(RunItem.event_id == fest.id, RunItem.status.in_(("live", "done")))):
            self.db.add_all([Cheer(run_item_id=item.id, user_id=who(x), count=n) for x, n in (("Nikhil", 21), ("Sara", 34), ("Ritika", 50))])
        for slug in ("autumn-showcase", "freshers-jam", "code-sprint-2026"):
            if slug in events:
                self.db.add_all([Vibe(event_id=events[slug].id, user_id=who(x), vibe=v, note=note) for x, v, note in (
                    ("Nikhil", "electric", "More of this, please."), ("Sara", "electric", ""), ("Zoya", "fun", "Start on time next year."), ("Joel", "chill", ""))])

    def reach(self):
        """Links, reviews, questions, ideas, speakers, permissions and payments. Also works on older sample data."""
        self.users |= {u.name.split()[0]: u for u in self.db.scalars(select(User).where(User.institution_id == 1))}
        events = {e.slug: e for e in self.db.scalars(select(Event))}
        clubs = {c.name: c for c in self.db.scalars(select(Club))}
        fest = events.get("campus-technology-fest-2027")
        if fest is None or "Aisha" not in self.users:
            return
        who = lambda name: self.users[name].id
        for name, club in clubs.items():  # names nobody uses, so a tap never lands on a stranger
            club.handles = {"instagram": f"cleo.sample.{name.split()[0].lower()}", "linkedin": f"cleo-sample-{name.split()[0].lower()}"}
        for name in ("Sara", "Nikhil", "Ritika", "Ananya"):
            self.users[name].handles = {"instagram": f"cleo.sample.{name.lower()}"}
        for q, a in KNOWN:
            self.add(Question(event_id=fest.id, text=q, answer=a, answered_by=who("Ananya"), answered_at=self.at(-4000)))
        ask = self.add(Question(event_id=fest.id, text="Can I bring a friend from another college?", created_at=self.at(-35)))
        self.db.add_all([QuestionAsker(question_id=ask.id, user_id=who(x)) for x in ("Sara", "Nikhil", "Pooja")])
        crowd = [u.id for u in self.users.values() if u.campus_role == "student" and u.email not in DEMO_LOGINS]
        for slug, (prompt, ideas) in IDEAS.items():
            if slug not in events:
                continue
            events[slug].ideas_open, events[slug].ideas_prompt = True, prompt
            for n, (what, name, up, down) in enumerate(ideas):
                idea = self.add(Idea(event_id=events[slug].id, user_id=who(name), text=what, created_at=self.at(-900 + 40 * n)))
                voters = [u for u in crowd[n * 3:] + crowd[: n * 3] if u != idea.user_id][: up + down]
                self.db.add_all([IdeaVote(idea_id=idea.id, user_id=u, up=i < up) for i, u in enumerate(voters)])
        for slug, rows in REVIEWS.items():
            if slug not in events:
                continue
            e = events[slug]
            for n, (name, stars, words, reply) in enumerate((*rows, ("Zoya", 0, "", ""))):  # Zoya went to all of them and hasn't rated one yet
                if not self.db.scalar(select(Registration.id).where(Registration.event_id == e.id, Registration.user_id == who(name))):
                    self.add(Registration(event_id=e.id, user_id=who(name), ticket_code=secrets.token_urlsafe(9), checked_in_at=e.starts_at, created_at=e.starts_at))
                if stars:
                    self.add(Review(event_id=e.id, user_id=who(name), stars=stars, text=words, reply=reply, created_at=e.ends_at + timedelta(hours=3 + n)))
        items = {i.title: i for i in self.db.scalars(select(RunItem).where(RunItem.event_id == fest.id))}
        for kind, name, job, org, bio, part, session, checked in (
                ("chief_guest", "Dr. Meera Krishnan", "Chief Architect", "Lattice Systems (fictional)",
                 "Built payment software that works on the cheapest phones and the worst networks. Started out fixing radios in her uncle's shop.",
                 "Gives the keynote and hands out the prizes", ("Keynote: Software for a billion people", "Prize giving"), True),
                ("speaker", "Imran Siddiqui", "Founder", "Tiffin Trail (fictional)", "Left college with a delivery app and forty regulars. Now feeds nine campuses.",
                 "On the founders' panel", ("Panel: Students who ship",), True),
                ("judge", "Prof. Kavitha Raman", "Head of Robotics", "Deccan Institute (fictional)", "Has judged robot fights for twelve years and still ducks.",
                 "Judges the arena", ("Robot arena qualifiers",), False)):
            s = Speaker(event_id=fest.id, kind=kind, name=name, designation=job, organisation=org, bio=bio, part=part,
                        links=[f"https://example.com/{name.split()[-1].lower()}"], checked_by=who("Ananya") if checked else None)
            s.sessions = [items[t] for t in session if t in items]
            self.add(s)
        menon, office = (self.db.scalar(select(User).where(User.campus_role == r).order_by(User.id)) for r in ("faculty", "admin"))
        for title, detail, holder, by, state, reason, ago, due in (
                ("Loudspeakers outside until 10 PM", "For the arena finals. We'll point them away from the hostels.", "Sound team", menon, "granted", "Fine, but off at 10 sharp.", 5000, None),
                ("Stay in the auditorium after hostel hours", "Eight of us to pack up. Names are with the warden.", "Stage crew", menon, "waiting", "", 150, 200),
                ("Fire safety check for the robot arena", "Batteries are being charged in the hall.", "Vikram Shetty", "Campus fire officer", "waiting", "", 300, 90),
                ("Food stall on the library lawn", "", "Hospitality team", office, "denied", "Exams are on in the reading room. The lunch lawn is free.", 7000, None)):
            person = by if isinstance(by, User) else None
            done = state != "waiting"
            self.add(Permission(event_id=fest.id, title=title, detail=detail, holder=holder, decider=person.name if person else by, decider_id=person and person.id, status=state,
                                reason=reason, asked_by=who("Ananya"), asked_at=self.at(-ago - 600), needed_by=self.at(due) if due else None,
                                decided_by=person.id if done else None, decided_at=self.at(-ago) if done else None))
        for name, visits, joined in (("Sara", 34, ("Pooja", "Neha")), ("Ananya", 21, ("Lakshmi",)), ("Nikhil", 8, ())):
            link = self.add(ShareLink(event_id=fest.id, user_id=who(name), code=secrets.token_urlsafe(6), visits=visits))
            for r in self.db.scalars(select(Registration).where(Registration.event_id == fest.id, Registration.user_id.in_([who(x) for x in joined]))):
                r.share_id = link.id

        def paid(event, name, label, amount, method, ago, **what):
            self.add(Payment(code=f"CLEO-{secrets.token_hex(4).upper()}", event_id=event.id, user_id=who(name), label=f"{label}, {event.name}" if what.get("extra_id") else f"{label} {event.name}",
                             amount=amount, status="paid", method=method, reference=f"practice_{secrets.token_hex(6)}", holds_until=self.at(-ago + 10), created_at=self.at(-ago - 1),
                             paid_at=self.at(-ago), **what))

        shirt = self.add(Extra(event_id=fest.id, name="Fest T-shirt", price=249, stock=60), Extra(event_id=fest.id, name="Evening snack box", price=60, stock=120))
        for n, (name, method) in enumerate((("Nikhil", "upi"), ("Sara", "card"), ("Neha", "upi"), ("Zoya", "wallet"))):
            paid(fest, name, "Fest T-shirt", 249, method, 700 - 90 * n, extra_id=shirt.id)
        if mic := events.get("open-mic-night"):
            mic.price = 99
            for n, r in enumerate(self.db.scalars(select(Registration).where(Registration.event_id == mic.id, Registration.status == "confirmed")).all()):
                paid(mic, r.user.name.split()[0], "Ticket for", 99, ("upi", "netbanking", "upi", "card")[n % 4], 800 - 60 * n, registration_id=r.id)
            if news := self.db.scalar(select(Announcement).where(Announcement.title == "Open mic sign-ups are open")):
                news.event_id = mic.id

    def photo(self, event, file, name, caption="", kind="album", at=0):
        full, thumb, w, h = shrink(b64encode((SAMPLES / f"{file}.jpg").read_bytes()).decode())
        return self.add(Photo(key=secrets.token_urlsafe(16), event_id=event.id, user_id=self.users[name].id, kind=kind, caption=caption,
                              full=full, thumb=thumb, width=w, height=h, created_at=self.at(at)))


def build(db: Session) -> None:
    b = Builder(db)
    b.people()
    b.things()
    b.fest()
    b.past()
    b.others()
    b.club_life()
    b.campus()
    b.together()
    b.reach()
    office(b)
    desks(b)
    # The runbook is made by the same code an organiser would use.
    from .api.memory import make_runbook

    make_runbook(b.last.id, b.users["Ananya"], db)


def seed_if_empty() -> None:
    with SessionLocal() as db:
        db.execute(text("select pg_advisory_xact_lock(:k)"), {"k": LOCK})
        if db.scalar(select(func.count()).select_from(User)) == 0:
            build(db)
        elif db.scalar(select(Club.id).where(Club.name == "Tech Club", Club.about == "")) and not db.scalar(
                select(Club.id).where(Club.name == MORE_CLUBS[0][0])):
            Builder(db).campus()  # sample data from an earlier version: add what's new, keep what's there
        if not db.scalar(select(Helpline.id).where(Helpline.event_id.is_(None)).limit(1)):
            Builder(db).together()
        if not db.scalar(select(Speaker.id).limit(1)) and not db.scalar(select(Question.id).limit(1)):
            Builder(db).reach()
        if not db.scalar(select(CalendarEntry.id).limit(1)) and not db.scalar(select(Paper.id).limit(1)):
            office(Builder(db))
        if not db.scalar(select(StockItem.id).limit(1)) and not db.scalar(select(SponsorPackage.id).limit(1)):
            desks(Builder(db))
        db.commit()


def reset() -> None:
    """Fresh demo data. People who are signed in as a demo person stay signed in."""
    with SessionLocal() as db:
        db.execute(text("select pg_advisory_xact_lock(:k)"), {"k": LOCK})
        signed_in = db.execute(select(LoginSession.token_hash, LoginSession.expires_at, User.email).join(
            User, User.id == LoginSession.user_id)).all()
        buzzes = db.execute(select(PushSubscription.endpoint, PushSubscription.p256dh, PushSubscription.auth, User.email).join(
            User, User.id == PushSubscription.user_id)).all()
        last = db.scalar(select(func.max(StateTransition.id))) or 0
        tables = ", ".join(t.name for t in Base.metadata.sorted_tables if t.name != "push_keys")
        db.execute(text(f"truncate {tables} restart identity cascade"))
        # History ids keep climbing, so open pages notice the reset.
        db.execute(text("select setval(pg_get_serial_sequence('state_transitions', 'id'), :n)"), {"n": last + 1})
        build(db)
        ids = dict(db.execute(select(User.email, User.id)).all())
        db.add_all([LoginSession(token_hash=h, expires_at=x, user_id=ids[mail]) for h, x, mail in signed_in if mail in ids])
        db.add_all([PushSubscription(endpoint=e, p256dh=p, auth=a, user_id=ids[mail]) for e, p, a, mail in buzzes if mail in ids])
        db.execute(update(Notification).values(push_status="skipped"))  # made-up history shouldn't buzz anyone
        db.commit()


def refresh_if_stale() -> None:
    """The fest is set "now", so it goes out of date. Start over after 4 hours, unless someone is using it."""
    with SessionLocal() as db:
        made = db.scalar(select(Event.created_at).where(Event.slug == "campus-technology-fest-2027"))
        used = db.scalar(select(func.max(StateTransition.at)).where(StateTransition.actor_id.is_not(None)))
    if made and made < now() - timedelta(hours=4) and used < now() - timedelta(minutes=30):
        reset()


if __name__ == "__main__":
    reset()
    print("Demo data is ready.")
