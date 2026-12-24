"""Made-up photos, kit, bills, sponsors, guests and certificates for the demo. Every person and company is fictional."""
import random
import secrets
from io import BytesIO

from PIL import Image, ImageDraw
from sqlalchemy import select

from .models import (
    Album, AssetLog, Assignment, BudgetLine, Certificate, Contact, Custody, Event, EventTeam, Expense, GuestCare, Photo, PhotoMark, Resource, Speaker, SponsorDeliverable, SponsorPackage, Sponsorship, StockItem, StockMove, Task, User)

DAY = 1440
INK = "#17131F"
AREAS = {"Media": "photos", "Hospitality": "guests"}
# (event, category, caption, who, featured, state, scene)
SHOTS = (
    ("campus-technology-fest-2027", "before", "Badges, badges, badges", "Priya", False, "approved", "desk"), ("campus-technology-fest-2027", "before", "The banner is finally straight", "Meghna", False, "approved", "stage"),
    ("campus-technology-fest-2027", "backstage", "Sound check with no sound", "Aditya", False, "approved", "lights"), ("campus-technology-fest-2027", "opening", "Lamp lit, fest open", "Meghna", True, "approved", "stage"),
    ("campus-technology-fest-2027", "audience", "Row one got here at seven", "Aditya", True, "approved", "crowd"), ("campus-technology-fest-2027", "contests", "Robots, two minutes in", "Meghna", False, "approved", "robots"),
    ("campus-technology-fest-2027", "volunteers", "The orange vests", "Kavya", False, "approved", "crowd"), ("campus-technology-fest-2027", "audience", "Blurry but happy", "Nikhil", False, "waiting", "lights"),
    ("campus-technology-fest-2027", "shows", "Best seat in the hall", "Sara", False, "waiting", "crowd"),
    ("code-sprint-2026", "contests", "Hour four of five", "Meghna", True, "approved", "desk"), ("code-sprint-2026", "closing", "Everyone shipped something", "Aditya", False, "approved", "crowd"), ("code-sprint-2026", "audience", "The demo queue", "Meghna", False, "approved", "stage"))


def scene(kind: str, seed: int) -> tuple[bytes, bytes, int, int]:
    """A drawn stand-in for a photo, so nobody's real picture is in the demo."""
    r, w, h = random.Random(seed), 1200, 800
    sky, floor, pop = r.choice((("#27A8FF", "#FFE9C7", "#FF9330"), ("#FF6FB1", "#FFF3DC", "#27A8FF"), ("#7B5BE6", "#FFE0B8", "#FFD23F"), ("#FFB44D", "#FFF3DC", "#FF6FB1")))
    img = Image.new("RGB", (w, h), sky)
    d = ImageDraw.Draw(img)
    line = {"outline": INK, "width": 8}
    d.rectangle((0, 520, w, h), fill=floor)
    d.line((0, 520, w, 520), fill=INK, width=8)
    if kind in ("stage", "lights"):
        for x in range(150, w, 300):
            d.polygon([(x, 60), (x - 130, 520), (x + 130, 520)], fill="#FFF6D6" if kind == "lights" else pop)
            d.ellipse((x - 34, 26, x + 34, 94), fill="#FFD23F", **line)
        d.rounded_rectangle((330, 190, 870, 430), 24, fill="#FFFFFF", **line)
        d.rectangle((390, 250, 810, 280), fill=pop)
        d.rectangle((390, 310, 700, 340), fill=sky)
    if kind == "desk":
        d.rounded_rectangle((120, 430, 1080, 640), 26, fill=pop, **line)
        for x in range(200, 1000, 210):
            d.rounded_rectangle((x, 330, x + 130, 430), 12, fill="#FFFFFF", **line)
    if kind == "robots":
        for x, c in ((260, pop), (740, "#FFFFFF")):
            d.rounded_rectangle((x, 330, x + 220, 560), 30, fill=c, **line)
            d.ellipse((x + 40, 390, x + 90, 440), fill=INK)
            d.ellipse((x + 130, 390, x + 180, 440), fill=INK)
            d.line((x + 110, 330, x + 110, 260), fill=INK, width=8)
            d.ellipse((x + 88, 216, x + 132, 260), fill="#FFD23F", **line)
    for i in range(16 if kind == "crowd" else 7):
        x, y, s = r.randint(20, w - 120), r.randint(560, 700), r.randint(80, 120)
        d.rounded_rectangle((x - 14, y + s - 14, x + s + 14, h + 40), 40, fill=r.choice(("#FF9330", "#27A8FF", "#FF6FB1", "#FFD23F", "#FFFFFF")), **line)
        d.ellipse((x, y, x + s, y + s), fill=r.choice(("#8D5524", "#C68642", "#E0AC69", "#F1C27D")), **line)
        d.pieslice((x, y, x + s, y + s), 180, 360, fill=INK)
    out = []
    for side in ((w, h), (480, 320)):
        b = BytesIO()
        img.resize(side).save(b, "JPEG", quality=80)
        out.append(b.getvalue())
    return out[0], out[1], w, h


def desks(b) -> None:
    db = b.db
    who = {u.name.split()[0]: u for u in db.scalars(select(User).order_by(User.id))}
    find = lambda slug: db.scalar(select(Event).where(Event.slug == slug))
    fest, sprint = find("campus-technology-fest-2027"), find("code-sprint-2026")
    if fest is None or "Meghna" not in who:
        return
    teams = {t.name: t for t in db.scalars(select(EventTeam).where(EventTeam.event_id == fest.id))}
    for name, area in AREAS.items():
        if name in teams:
            teams[name].looks_after = area
    photos(b, who, {e.slug: e for e in (fest, sprint) if e}, fest, sprint)
    kit(b, who, fest)
    money(b, who, teams, fest)
    sponsors(b, fest)
    guests(b, who, fest)
    if sprint:
        certificates(b, who, sprint)


def photos(b, who, events, fest, sprint) -> None:
    album = lambda e, name, cat, public, by="Meghna": b.add(Album(event_id=e.id, name=name, category=cat, is_public=public, code=secrets.token_urlsafe(9), created_by=who[by].id))
    day, behind = album(fest, "The big day", "other", True), album(fest, "Behind the scenes", "backstage", False)
    last = album(sprint, "Code Sprint 2026", "contests", True) if sprint else None
    fest.check_photos = True
    for n, (slug, cat, caption, by, featured, state, kind) in enumerate(SHOTS):
        if e := events.get(slug):
            full, thumb, w, h = scene(kind, n)
            into = last if e is sprint else behind if cat in ("before", "backstage") else day
            p = b.add(Photo(key=secrets.token_urlsafe(16), event_id=e.id, user_id=who[by].id, kind="album", caption=caption, full=full, thumb=thumb, width=w, height=h, category=cat, featured=featured, state=state,
                            agreed=state == "approved", album_id=into.id if state == "approved" else None, created_at=b.at(-60 + n) if e is fest else e.starts_at))
            for fan in ("Kavya", "Sara", "Ritika", "Neha", "Rahul")[:(n * 3) % 6]:
                b.add(PhotoMark(photo_id=p.id, user_id=who[fan].id, kind="love"))


def kit(b, who, fest) -> None:
    proj = b.db.scalar(select(Resource).where(Resource.name == "Projector"))
    if proj is None or not proj.owner_club_id:
        return
    club = proj.owner_club_id
    add = lambda name, category, value, **k: b.add(Resource(institution_id=1, owner_club_id=club, kind="equipment", name=name, category=category, value=value, location="Tech room", checked_at=b.at(-40 * DAY), **k))
    proj.value, proj.serial, proj.check_every, proj.checked_at = 42000, "PJ-20881", 90, b.at(-100 * DAY)
    mic = add("Wireless mic pair", "microphone", 8500, condition="new")
    lap = add("Demo laptop", "laptop", 55000, serial="LT-4410", condition="worn")
    cable = add("Extension reels, set of 4", "other", 3200, status="out_of_service", condition="repair")
    b.add(Custody(resource_id=mic.id, holder_id=who["Kavya"].id, due_at=b.at(300), event_id=fest.id))
    log = lambda r, kind, note, days, by, cost=0: b.add(AssetLog(resource_id=r.id, kind=kind, note=note, by_id=who[by].id, at=b.at(days * DAY), cost=cost))
    for r in (proj, mic, lap, cable):
        log(r, "added", "", -200, "Ananya")
    log(proj, "repaired", "New lamp", -100, "Ananya", 3800)
    log(proj, "out", "To Karan", -3, "Ananya")
    log(mic, "out", "To Kavya", 0, "Ananya")
    log(lap, "checked", "Battery lasts two hours", -40, "Arjun")
    log(cable, "damaged", "One reel sparks", -6, "Arjun")
    log(cable, "repair", "With the electrician", -5, "Arjun", 400)
    for name, unit, amount, low, used in (("Gaffer tape", "rolls", 4, 5, 6), ("Name badges", "badges", 180, 50, 220), ("Whiteboard markers", "markers", 14, 6, 10), ("AA batteries", "batteries", 22, 12, 18)):
        s = b.add(StockItem(club_id=club, name=name, unit=unit, amount=amount, low_at=low, location="Tech room, shelf 2"))
        b.add(StockMove(item_id=s.id, change=amount + used, note="Bought for the term", by_id=who["Ananya"].id, at=b.at(-30 * DAY)))
        b.add(StockMove(item_id=s.id, change=-used, note="Setting up", event_id=fest.id, by_id=who["Kavya"].id, at=b.at(-1 * DAY)))


def money(b, who, teams, fest) -> None:
    lines = {x.label: x for x in b.db.scalars(select(BudgetLine).where(BudgetLine.event_id == fest.id))}
    for label, team, category in (("Lunch", "Hospitality", "food"), ("Stage and lights", "Stage", "stage"), ("Prizes", None, "prizes"), ("Nimbus Labs sponsorship", None, "sponsors"), ("Student council grant", None, "grant")):
        if label in lines:
            lines[label].category = category
            lines[label].team_id = teams[team].id if team in teams else None
    ids = {k: t.id for k, t in teams.items()}
    line = b.add(BudgetLine(event_id=fest.id, kind="expense", label="Printing and signs", planned=6000, actual=2350, team_id=ids.get("Registration"), category="printing"))
    bill = lambda what, amount, by, team, status, at, **k: b.add(Expense(event_id=fest.id, what=what, amount=amount, by_id=who[by].id, team_id=ids.get(team), status=status, created_at=b.at(at), **k))
    ok = {"line_id": line.id, "decided_by": who["Ananya"].id}
    bill("Badge printing", 1600, "Priya", "Registration", "paid", -4 * DAY, decided_at=b.at(-3 * DAY), paid_at=b.at(-2 * DAY), paid_note="UPI", **ok)
    bill("Direction signs", 750, "Rahul", "Registration", "approved", -2 * DAY, decided_at=b.at(-1 * DAY), **ok)
    bill("Auto to fetch the banners", 220, "Yash", "Logistics", "waiting", -300)
    bill("Water cans, 20", 900, "Tanvi", "Hospitality", "waiting", -120)
    bill("Snacks for the media team", 640, "Aditya", "Media", "rejected", -1 * DAY, reason="Lunch already covers the crew.", decided_by=who["Ananya"].id, decided_at=b.at(-600))


def sponsors(b, fest) -> None:
    pack = lambda name, amount, benefits, places: b.add(SponsorPackage(event_id=fest.id, name=name, amount=amount, benefits=benefits, places=places))
    gold = pack("Title", 60000, ["Logo on the stage screen", "Post with event photos", "A stall by the main gate", "Named in the opening"], 1)
    pack("Stall", 25000, ["A stall by the main gate", "Logo on the website"], 4)
    pack("Friend", 10000, ["Logo on the website"], None)
    nimbus = b.db.scalar(select(Contact).where(Contact.name.startswith("Nimbus Labs")))
    if nimbus:
        line = b.db.scalar(select(BudgetLine).where(BudgetLine.event_id == fest.id, BudgetLine.contact_id == nimbus.id))
        b.add(Sponsorship(event_id=fest.id, contact_id=nimbus.id, package_id=gold.id, line_id=line and line.id, status="agreed", amount=60000, paid=60000, paid_at=b.at(-6 * DAY), placement="Stage screen, left side", show=True))
        for title, at, done in (("A stall by the main gate", 60, -90), ("Named in the opening", 0, -20)):
            b.add(SponsorDeliverable(event_id=fest.id, contact_id=nimbus.id, title=title, due_at=b.at(at), done_at=b.at(done), proof="Seen by the Stage team"))
        for name, amount, status in (("Bluebird Snacks (fictional)", 25000, "proposed"), ("Volt Cycles (fictional)", 10000, "declined")):
            c = b.add(Contact(club_id=nimbus.club_id, kind="sponsor", name=name, reach="hello@" + name.split()[0].lower() + ".example"))
            b.add(Sponsorship(event_id=fest.id, contact_id=c.id, status=status, amount=amount))


def guests(b, who, fest) -> None:
    rows = b.db.scalars(select(Speaker).where(Speaker.event_id == fest.id).order_by((Speaker.kind != "chief_guest"), Speaker.id)).all()
    plans = ({"answer": "yes", "stage": "here", "stage_at": b.at(-40), "escort_id": who["Kavya"].id, "arrives_at": b.at(-70), "arrives_by": "Flight, then our car", "pickup": "Airport, Gate 3", "stay": "Guest house, room 4", "stay_from": b.at(-60), "stay_to": b.at(DAY),
              "food": "Vegetarian", "party": 2, "protocol": "The Principal receives them at the main gate.", "phone": "+91 90000 00101", "email": "guest1@example.com"},
             {"answer": "yes", "stage": "expected", "arrives_at": b.at(90), "arrives_by": "Own car", "food": "No nuts", "phone": "+91 90000 00102", "email": "guest2@example.com"},
             {"answer": "invited", "email": "guest3@example.com"})
    for s, plan in zip(rows, plans, strict=False):
        b.add(GuestCare(speaker_id=s.id, code=secrets.token_urlsafe(12), invited_at=b.at(-20 * DAY), answered_at=b.at(-15 * DAY) if plan["answer"] == "yes" else None, **plan))


def certificates(b, who, sprint) -> None:
    hours: dict[int, float] = {}
    for a in b.db.scalars(select(Assignment).join(Task).where(Task.event_id == sprint.id, Assignment.status == "completed")):
        hours[a.user_id] = hours.get(a.user_id, 0) + (a.ends_at - a.starts_at).total_seconds() / 3600
    for uid in list(hours)[:-1]:  # one is left, so there's something to press
        b.add(Certificate(event_id=sprint.id, user_id=uid, kind="volunteer", hours=round(hours[uid], 1), code=f"CLEO-{secrets.token_hex(4).upper()}", issued_by=who["Ananya"].id, issued_at=sprint.ends_at))
