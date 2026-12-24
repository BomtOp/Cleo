"""Photos, kit, bills, sponsors, guests and certificates."""
import base64
from datetime import datetime, timedelta, timezone
from io import BytesIO

from PIL import Image
from sqlalchemy import func, select

from app import worker
from app.models import BudgetLine, Certificate, Custody, Event, EventTeam, Notification, Photo, Resource, Speaker, SponsorDeliverable, StockItem, User
from app.services import kit

FEST = "campus-technology-fest-2027"
PDF = base64.b64encode(b"%PDF-1.4\n%a bill\n").decode()


def picture(colour="red") -> str:
    out = BytesIO()
    Image.new("RGB", (60, 40), colour).save(out, "JPEG")
    return base64.b64encode(out.getvalue()).decode()


def soon(hours: float) -> str:
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat()


def event(db, slug=FEST) -> int:
    return db.scalar(select(Event.id).where(Event.slug == slug))


def person(db, name) -> int:
    return db.scalar(select(User.id).where(User.email == f"{name}@demo.cleo"))


def fetch(who, kind, item, expect=200):
    r = who("POST", f"/files/{kind}/{item}")
    if r.status_code != 200:
        assert r.status_code == expect, r.text
        return None
    r = who("GET", r.json()["path"])
    assert r.status_code == expect, r.text
    return r


# ---- photos

def test_photos_wait_for_a_yes(as_, db):
    e = event(db)
    guest, media, other = as_("nikhil"), as_("meghna"), as_("sara")
    p = guest("POST", f"/events/{e}/album", 201, json={"data": picture(), "category": "audience", "agreed": True})
    assert p["state"] == "waiting"
    sees = lambda who: p["id"] in [x["id"] for x in who("GET", f"/events/{e}/album", 200)["photos"]]
    assert sees(guest) and sees(media) and not sees(other)
    assert other("POST", f"/photos/{p['id']}/mark", json={"kind": "love"}).status_code == 404
    assert guest("POST", f"/events/{e}/album/check", json={"photo_ids": [p["id"]], "yes": True}).status_code == 403
    assert guest("PATCH", f"/photos/{p['id']}", json={"featured": True}).status_code == 409
    assert media("PATCH", f"/photos/{p['id']}", json={"featured": True}).status_code == 409  # approve first
    assert media("POST", f"/events/{e}/album/check", 200, json={"photo_ids": [p["id"]], "yes": True})["changed"] == 1
    assert media("POST", f"/events/{e}/album/check", 200, json={"photo_ids": [p["id"]], "yes": True})["changed"] == 0
    assert sees(other)
    assert media("POST", f"/events/{e}/album", 201, json={"data": picture()})["state"] == "approved"  # the media head's own don't wait


def test_public_album_shows_only_what_people_agreed_to(as_, db):
    e = event(db)
    media, anyone = as_("meghna"), as_()
    a = media("POST", f"/events/{e}/albums", 201, json={"name": "Finals", "category": "contests"})
    ids = [media("POST", f"/events/{e}/album", 201, json={"data": picture(c), "album_id": a["id"], "agreed": ok})["id"] for c, ok in (("red", True), ("blue", False))]
    assert anyone("GET", f"/public/albums/{a['code']}").status_code == 404  # private until someone says so
    media("PUT", f"/albums/{a['id']}", 200, json={"name": "Finals", "category": "contests", "is_public": True})
    seen = anyone("GET", f"/public/albums/{a['code']}", 200)
    assert [p["id"] for p in seen["photos"]] == ids[:1] and "user_id" not in seen["photos"][0]
    new = media("PUT", f"/albums/{a['id']}", 200, json={"name": "Finals", "is_public": False})["code"]
    assert new != a["code"] and anyone("GET", f"/public/albums/{a['code']}").status_code == 404
    assert as_("nikhil")("POST", f"/events/{e}/albums", json={"name": "Mine"}).status_code == 403


def test_videos_and_downloads(as_, db):
    e, media = event(db), as_("meghna")
    clip = base64.b64encode(b"\x00\x00\x00\x18ftypmp42" + bytes(range(200))).decode()
    p = media("POST", f"/events/{e}/album", 201, json={"data": "", "clip": clip, "category": "shows"})["id"]
    row = next(x for x in media("GET", f"/events/{e}/album", 200)["photos"] if x["id"] == p)
    assert row["clip"] == "video/mp4"
    part = media("GET", f"/clips/{row['key']}", headers={"Range": "bytes=4-7"})
    assert part.status_code == 206 and part.content == b"ftyp" and part.headers["content-range"] == "bytes 4-7/212"
    assert media("GET", f"/clips/{row['key']}", headers={"Range": "bytes=900-"}).status_code == 416
    assert media("POST", f"/events/{e}/album", json={"data": "", "clip": base64.b64encode(b"<script>").decode()}).status_code == 422
    assert fetch(media, "photos", e).content[:2] == b"PK"
    assert fetch(as_("nikhil"), "photos", e, 403) is None
    desk = media("GET", f"/events/{e}/album/desk", 200)
    assert desk["videos"] == 1 and desk["waiting"] == 2 and "closing" in [m["key"] for m in desk["missing"]] and "opening" not in [m["key"] for m in desk["missing"]]
    wall = as_("nikhil")("GET", f"/events/{e}/wall", 200)
    assert wall["chapters"][0]["key"] == "before" and wall["best"]


# ---- kit

def test_kit_cannot_be_promised_twice(as_, db):
    lead, e = as_("ananya"), event(db)
    club = db.scalar(select(Event.club_id).where(Event.id == e))
    lap = db.scalar(select(Resource.id).where(Resource.name == "Demo laptop"))
    robots = event(db, "robot-night")
    b = as_("ishita")("POST", f"/events/{robots}/bookings", 201, json={"resource_id": lap, "starts_at": soon(5), "ends_at": soon(8)})
    lead("POST", f"/bookings/{b['id']}/decide", 200, json={"approve": True})
    kavya = person(db, "kavya")
    clash = lead("POST", f"/clubs/{club}/assets/{lap}/take", json={"holder_id": kavya, "due_at": soon(6)})
    assert clash.status_code == 409 and "Robot Night" in clash.json()["message"]
    assert lead("POST", f"/clubs/{club}/assets/{lap}/take", json={"holder_id": kavya, "due_at": soon(-1)}).status_code == 422
    lead("POST", f"/clubs/{club}/assets/{lap}/take", 201, json={"holder_id": kavya, "due_at": soon(4)})
    assert lead("POST", f"/clubs/{club}/assets/{lap}/take", json={"holder_id": kavya, "due_at": soon(4)}).status_code == 409
    # Whoever has it can say it broke, and the event that booked it hears.
    as_("kavya")("POST", f"/kit/{lap}/report", 200, json={"kind": "damaged", "note": "Screen cracked"})
    assert as_("kavya")("POST", f"/kit/{lap}/report", json={"kind": "repaired"}).status_code == 403
    assert db.scalar(select(func.count()).select_from(Notification).where(Notification.title == "Demo laptop is out of use", Notification.user_id == person(db, "ishita"))) == 1
    lead("POST", f"/clubs/{club}/assets/{lap}/return", 200, json={"works": False})
    assert lead("POST", f"/clubs/{club}/assets/{lap}/take", json={"holder_id": kavya, "due_at": soon(4)}).status_code == 409
    lead("POST", f"/kit/{lap}/report", 200, json={"kind": "repaired", "note": "New screen", "cost": 6000})
    seen = lead("GET", f"/kit/{lap}", 200)
    assert seen["status"] == "ok" and seen["spent"] == 6000 and [h["kind"] for h in seen["history"][:4]] == ["repaired", "back", "damaged", "out"]
    stranger = as_("zoya")("GET", f"/kit/{lap}", 200)
    assert stranger["history"] == [] and stranger["value"] == 0 and not stranger["can_manage"]
    assert fetch(lead, "kit-tags", club).content[:5] == b"%PDF-" and fetch(lead, "kit-list", club).content[:5] == b"%PDF-"


def test_late_kit_is_chased_once_a_day(as_, db):
    as_("ananya")
    c = db.scalar(select(Custody).join(Resource).where(Resource.name == "Projector", Custody.returned_at.is_(None)))
    assert kit.chase(db) >= 1
    db.commit()
    assert kit.chase(db) == 0
    assert "should be back" in db.scalar(select(Notification.title).where(Notification.user_id == c.holder_id).order_by(Notification.id.desc()).limit(1))
    worker.run_once()


def test_stock_never_goes_below_zero(as_, db):
    s = db.scalar(select(StockItem).where(StockItem.name == "Whiteboard markers"))
    member, lead = as_("kavya"), as_("ananya")
    assert member("POST", f"/stock/{s.id}/move", json={"change": 5}).status_code == 403
    assert "only 14" in member("POST", f"/stock/{s.id}/move", json={"change": -15}).json()["message"]
    key = {"Idempotency-Key": "one-press"}
    for _ in range(2):
        assert member("POST", f"/stock/{s.id}/move", 200, headers=key, json={"change": -9, "note": "Workshop"})["amount"] == 5
    assert db.scalar(select(Notification.title).where(Notification.user_id == person(db, "ananya"), Notification.title.contains("Running low"))) == "Running low on Whiteboard markers"
    lead("POST", f"/stock/{s.id}/move", 200, json={"change": 20})
    assert as_("zoya")("GET", f"/clubs/{s.club_id}/stock").status_code == 403


# ---- money

def test_a_bill_from_receipt_to_payback(as_, db):
    e = event(db)
    crew, lead, prof = as_("kavya"), as_("ananya"), as_("prof.menon")
    line = db.scalar(select(BudgetLine).where(BudgetLine.event_id == e, BudgetLine.label == "Prizes"))
    before = line.actual
    b = crew("POST", f"/events/{e}/expenses", 201, json={"what": "Trophy", "amount": 1200, "receipt": PDF, "receipt_name": "shop.pdf"})["id"]
    mine = crew("GET", f"/events/{e}/expenses", 200)
    assert [x["id"] for x in mine["bills"]] == [b] and mine["lines"] == [] and not mine["can_manage"]
    doc = mine["bills"][0]["files"][0]["id"]
    assert fetch(crew, "document", doc).content.startswith(b"%PDF") and fetch(lead, "document", doc) and fetch(as_("divya"), "document", doc, 404) is None
    assert crew("POST", f"/expenses/{b}/decide", json={"yes": True, "line_id": line.id}).status_code == 403
    assert prof("POST", f"/expenses/{b}/decide", json={"yes": True, "line_id": line.id}).status_code == 403
    assert lead("POST", f"/expenses/{b}/decide", json={"yes": True}).status_code == 422
    assert lead("POST", f"/expenses/{b}/paid", json={}).status_code == 409
    lead("POST", f"/expenses/{b}/decide", 200, json={"yes": True, "line_id": line.id})
    assert lead("POST", f"/expenses/{b}/decide", json={"yes": True, "line_id": line.id}).status_code == 409
    db.refresh(line)
    assert line.actual == before + 1200
    assert lead("PATCH", f"/events/{e}/budget/{line.id}", json={"actual": 100}).status_code == 409  # less than its own bills
    assert lead("DELETE", f"/events/{e}/budget/{line.id}").status_code == 409
    assert crew("DELETE", f"/expenses/{b}").status_code == 409 and crew("DELETE", f"/documents/{doc}").status_code == 409
    lead("POST", f"/expenses/{b}/paid", 200, json={"note": "UPI"})
    assert lead("POST", f"/expenses/{b}/paid", json={}).status_code == 409
    own = lead("POST", f"/events/{e}/expenses", 201, json={"what": "Taxi", "amount": 300})["id"]
    assert lead("POST", f"/expenses/{own}/decide", json={"yes": True, "line_id": line.id}).status_code == 403  # not your own


def test_heads_see_their_department_and_exports_are_safe(as_, db):
    e = event(db)
    seen = as_("priya")("GET", f"/events/{e}/expenses", 200)
    assert {x["what"] for x in seen["bills"]} == {"Badge printing", "Direction signs"} and [s["name"] for s in seen["shares"]] == ["Registration"]
    assert as_("zoya")("GET", f"/events/{e}/expenses").status_code == 403
    as_("yash")("POST", f"/events/{e}/expenses", 201, json={"what": "=HYPERLINK(1)", "amount": 5})
    text = fetch(as_("ananya"), "money-csv", e).content.decode("utf-8-sig")
    assert "'=HYPERLINK(1)" in text and "Lunch" in text
    assert fetch(as_("ananya"), "money-pdf", e).content[:5] == b"%PDF-" and fetch(as_("kavya"), "money-pdf", e, 403) is None


# ---- sponsors

def test_a_sponsor_agrees_once_and_pays(as_, db):
    e, lead = event(db), as_("ananya")
    pack = lead("POST", f"/events/{e}/packages", 201, json={"name": "Lunch", "amount": 5000, "benefits": ["Name on the lunch tent", "A thank-you post"], "places": 1})["id"]
    a, b = (lead("POST", f"/events/{e}/sponsors", 201, json={"name": n, "package_id": pack})["id"] for n in ("Sample Foods", "Sample Drinks"))
    assert lead("POST", f"/sponsors/{a}/paid", json={"amount": 10}).status_code == 409
    lead("POST", f"/sponsors/{a}/status", 200, json={"status": "agreed"})
    assert lead("POST", f"/sponsors/{a}/status", json={"status": "agreed"}).status_code == 409
    assert "taken" in lead("POST", f"/sponsors/{b}/status", json={"status": "agreed"}).json()["message"]
    deal = next(s for s in lead("GET", f"/events/{e}/sponsors", 200)["sponsors"] if s["id"] == a)
    assert len(deal["promises"]) == 2 and lead("PATCH", f"/sponsors/{a}", json={"amount": 1}).status_code == 409
    lead("POST", f"/sponsors/{a}/paid", 200, json={"amount": 2000})
    assert lead("POST", f"/sponsors/{a}/paid", json={"amount": 4000}).status_code == 409
    line = db.scalar(select(BudgetLine).where(BudgetLine.contact_id == deal["contact_id"]))
    assert (line.planned, line.actual) == (5000, 2000)
    assert lead("POST", f"/sponsors/{a}/status", json={"status": "declined"}).status_code == 409
    lead("POST", f"/events/{e}/promises/{deal['promises'][0]['id']}/done", 200, json={"proof": "On the tent all day"})
    assert db.get(SponsorDeliverable, deal["promises"][0]["id"]).proof == "On the tent all day"
    lead("PATCH", f"/sponsors/{a}", 200, json={"show": True, "link": "https://foods.example"})
    assert lead("PATCH", f"/sponsors/{a}", json={"link": "javascript:alert(1)"}).status_code == 422
    thanks = as_()("GET", f"/public/events/{FEST}/thanks", 200)
    assert "Sample Foods" in [t["name"] for t in thanks] and all(set(t) == {"id", "name", "logo", "link"} for t in thanks)
    for kind in ("sponsor-proposal", "sponsor-report"):
        assert fetch(lead, kind, a).content[:5] == b"%PDF-"
    assert as_("kavya")("GET", f"/events/{e}/sponsors").status_code == 403


def test_backing_out_takes_the_money_and_promises_with_it(as_, db):
    e, lead = event(db), as_("ananya")
    pack = lead("POST", f"/events/{e}/packages", 201, json={"name": "Tea", "amount": 900, "benefits": ["A tea stall sign"]})["id"]
    s = lead("POST", f"/events/{e}/sponsors", 201, json={"name": "Sample Tea", "package_id": pack})["id"]
    count = lambda: (db.scalar(select(func.count()).select_from(BudgetLine)), db.scalar(select(func.count()).select_from(SponsorDeliverable)))
    was = count()
    lead("POST", f"/sponsors/{s}/status", 200, json={"status": "agreed"})
    db.rollback()
    assert count() == (was[0] + 1, was[1] + 1)
    lead("POST", f"/sponsors/{s}/status", 200, json={"status": "declined"})
    db.rollback()
    assert count() == was


# ---- guests

def test_guest_answers_and_the_escort_meets_them(as_, db):
    e = event(db)
    head, escort, anyone = as_("tanvi"), as_("rahul"), as_()  # Tanvi's department looks after guests
    g = as_("ananya")("POST", f"/events/{e}/speakers", 201, json={"name": "Test Guest", "kind": "judge"})["id"]
    head("PATCH", f"/guests/{g}", 200, json={"protocol": "Private note", "phone": "+91 90000 12345", "email": "g@example.com"})
    board = lambda: next(x for x in head("GET", f"/events/{e}/hospitality", 200)["guests"] if x["id"] == g)
    code = board()["link"].split("/")[-1]
    assert anyone("GET", f"/invites/{code}").status_code == 404  # not until they've been invited
    link = head("POST", f"/guests/{g}/invited", 200)["link"]
    assert head("POST", f"/guests/{g}/invited", 200)["link"] == link
    page = anyone("GET", f"/invites/{code}", 200)
    assert "protocol" not in page and "phone" not in page and page["answer"] == "invited"
    assert anyone("POST", f"/invites/{code}", json={"coming": True, "party": 0}).status_code == 422
    anyone("POST", f"/invites/{code}", 200, json={"coming": True, "party": 2, "food": "Jain", "arrives_at": soon(3), "arrives_by": "Train"})
    assert board()["answer"] == "yes" and "Nobody is meeting them" in board()["missing"]
    assert head("PATCH", f"/guests/{g}", json={"leaves_at": soon(1)}).status_code == 422  # before they arrive
    assert escort("POST", f"/guests/{g}/stage", json={"stage": "here"}).status_code == 404
    head("PATCH", f"/guests/{g}", 200, json={"escort_id": person(db, "rahul")})
    mine = next(x for x in escort("GET", "/me/guests", 200) if x["id"] == g)
    assert mine["phone"] == "+91 90000 12345" and "email" not in mine
    escort("POST", f"/guests/{g}/stage", 200, json={"stage": "here"})
    assert escort("POST", f"/guests/{g}/stage", json={"stage": "expected"}).status_code == 403
    escort("POST", f"/guests/{g}/kit", 200)
    assert board()["kit_given"] and board()["stage"] == "here"
    escort("POST", f"/guests/{g}/stage", 200, json={"stage": "left"})
    assert g not in [x["id"] for x in escort("GET", "/me/guests", 200)]
    assert as_("kavya")("GET", f"/events/{e}/hospitality").status_code == 403 and as_("prof.menon")("GET", f"/events/{e}/hospitality").status_code == 403
    assert "phone" not in as_("zoya")("GET", f"/events/{e}/speakers", 200)[0]
    assert fetch(head, "invitation", g).content[:5] == b"%PDF-" and fetch(head, "guest-plan", e).content[:5] == b"%PDF-"


# ---- certificates

def test_certificates_come_from_the_records(as_, db):
    lead, sprint = as_("ananya"), event(db, "code-sprint-2026")
    assert lead("POST", f"/events/{event(db)}/certificates", json={"kind": "volunteer"}).status_code == 409  # still on
    ready = [x for x in lead("GET", f"/events/{sprint}/certificates", 200)["ready"] if x["kind"] == "volunteer"]
    assert len(ready) == 1
    assert lead("POST", f"/events/{sprint}/certificates", 201, json={"kind": "volunteer"})["made"] == 1
    assert lead("POST", f"/events/{sprint}/certificates", 201, json={"kind": "volunteer"})["made"] == 0
    c = db.scalar(select(Certificate).where(Certificate.event_id == sprint, Certificate.user_id == person(db, "kavya")))
    kavya, anyone = as_("kavya"), as_()
    assert fetch(kavya, "certificate", c.id).content[:5] == b"%PDF-" and fetch(as_("zoya"), "certificate", c.id, 403) is None
    assert anyone("GET", f"/verify/{c.code.lower()}", 200)["valid"]
    assert anyone("GET", "/verify/CLEO-00000000").status_code == 404
    lead("POST", f"/certificates/{c.id}/cancel", 200, json={"why": "Wrong hours"})
    assert not anyone("GET", f"/verify/{c.code}", 200)["valid"] and fetch(kavya, "certificate", c.id, 409) is None
    assert kavya("POST", f"/events/{sprint}/certificates", json={"kind": "volunteer"}).status_code == 403
    assert lead("POST", f"/events/{sprint}/certificates/winner", json={"user_id": person(db, "zoya"), "detail": "First place"}).status_code in (201, 422)
    assert fetch(kavya, "record", 0).content[:5] == b"%PDF-"
    mine = kavya("GET", "/me/passport", 200)
    assert mine["attendance"]["all"] >= 1 and anyone("GET", f"/passport/{mine['user_id']}/{mine['code']}", 200)["attendance"] is None


def test_a_department_can_be_given_one_area(as_, db):
    e = event(db)
    stage = db.scalar(select(EventTeam).where(EventTeam.event_id == e, EventTeam.name == "Stage"))
    head = as_("sneha")
    assert head("GET", f"/events/{e}/sponsors").status_code == 403
    assert head("PUT", f"/events/{e}/departments/{stage.id}/area", json={"area": "sponsors"}).status_code == 403
    as_("ananya")("PUT", f"/events/{e}/departments/{stage.id}/area", 200, json={"area": "sponsors"})
    assert head("GET", f"/events/{e}/sponsors", 200)["can_manage"]
    assert head("GET", f"/events/{e}/budget").status_code == 403


def test_sample_photos_are_there(as_, db):
    as_("ananya")
    assert db.scalar(select(func.count()).select_from(Photo).where(Photo.kind == "album")) >= 10 and db.scalar(select(func.count()).select_from(Speaker)) > 0


def test_the_desk_counts_every_step_and_a_handover_carries_the_money(as_, db):
    ananya, tanvi = as_("ananya"), as_("tanvi")
    fest = f"/events/{event(db)}"
    steps = lambda: {s["name"]: s for s in ananya("GET", f"{fest}/desk", 200)["steps"]}
    before = steps()
    assert before["The idea"]["state"] == "ok" and before["Handover"]["club"] == 1
    tanvi("POST", f"{fest}/expenses", 201, json={"what": "Ice, 10 bags", "amount": 300})
    assert before["Budget"]["note"] != steps()["Budget"]["note"]
    h = ananya("POST", "/clubs/1/handovers", 201, json={"incoming_president_id": db.scalar(select(User.id).where(User.email.like("farhan%"))), "label": "2027-28"})
    assert any("Ice, 10 bags" in i["title"] for i in h["items"])
    assert any(i["title"].startswith("Promised to a sponsor") for i in h["items"])
