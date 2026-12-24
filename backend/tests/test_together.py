"""Posters, album, chat, alerts, help, cheers and squads."""
from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO

from PIL import Image
from sqlalchemy import select

from app.models import Complaint, IdempotencyKey, Photo

FEST = "/events/1"


def picture(size=(2400, 1200), kind="JPEG", **save) -> str:
    out = BytesIO()
    Image.new("RGB", size, "#27A8FF").save(out, kind, **save)
    return b64encode(out.getvalue()).decode()


def unread(caller, title: str) -> list[dict]:
    return [n for n in caller("GET", "/notifications", 200)["items"] if title in n["title"]]


def test_only_organisers_change_the_poster_and_the_old_one_goes(as_, db):
    ananya, kavya = as_("ananya"), as_("kavya")
    old = as_()("GET", "/public/events/campus-technology-fest-2027", 200)["poster"]
    kavya("PUT", f"{FEST}/poster", 403, json={"data": picture()})
    new = ananya("PUT", f"{FEST}/poster", 200, json={"data": "data:image/jpeg;base64," + picture()})["poster"]
    assert as_()("GET", f"/photos/{old}.jpg").status_code == 404
    r = as_()("GET", f"/photos/{new}.jpg")
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"
    assert Image.open(BytesIO(r.content)).size == (1400, 700)
    ananya("DELETE", f"{FEST}/poster", 200)
    assert as_("zoya")("GET", FEST, 200)["poster"] == ""


def test_uploads_are_checked_and_lose_their_location(as_, db):
    sara = as_("sara")
    for bad in ("not a picture", b64encode(b"<svg onload=alert(1)>").decode(), b64encode(b"\xff\xd8\xff" + b"0" * 50).decode()):
        sara("POST", f"{FEST}/album", 422, json={"data": bad})
    sara("POST", f"{FEST}/album", 413, json={"data": "A" * 9_000_000})
    exif = Image.Exif()
    exif[0x010F], exif[0x8825] = "Phone", {1: "N", 2: (17.0, 35.0, 0.0)}
    pid = sara("POST", f"{FEST}/album", 201, json={"data": picture((300, 200), exif=exif), "caption": "Hi"})["id"]
    saved = Image.open(BytesIO(db.get(Photo, pid).full))
    assert saved.size == (300, 200) and not dict(saved.getexif())


def test_album_is_for_people_with_a_ticket(as_):
    zoya = as_("zoya")
    assert zoya("GET", f"{FEST}/album", 200)["can_add"] is False
    zoya("POST", f"{FEST}/album", 403, json={"data": picture((50, 50))})
    zoya("POST", f"{FEST}/register", 201)
    zoya("POST", f"{FEST}/album", 201, json={"data": picture((50, 50))})
    zoya("GET", "/events/5/album", 404)  # the photo walk isn't approved yet
    mine = zoya("GET", f"{FEST}/album", 200)["photos"][0]
    assert mine["mine"] and "reports" not in mine
    as_("nikhil")("DELETE", f"/photos/{mine['id']}", 404)  # still waiting for the media team, so nobody else knows it's there
    zoya("DELETE", f"/photos/{mine['id']}", 200)


def test_three_reports_hide_a_photo_until_an_organiser_looks(as_):
    ananya, sara = as_("ananya"), as_("sara")
    pid = next(p["id"] for p in sara("GET", f"{FEST}/album", 200)["photos"] if p["state"] == "approved")
    for who in ("nikhil", "sara", "neha"):
        for _ in range(2 if who == "nikhil" else 1):  # reporting twice counts once
            as_(who)("POST", f"/photos/{pid}/mark", 200, json={"kind": "report"})
    assert pid not in {p["id"] for p in sara("GET", f"{FEST}/album", 200)["photos"]}
    seen = next(p for p in ananya("GET", f"{FEST}/album", 200)["photos"] if p["id"] == pid)
    assert seen["hidden"] and seen["reports"] == 3 and unread(ananya, "hidden after three")
    sara("POST", f"/photos/{pid}/hidden?on=false", 404)
    ananya("POST", f"/photos/{pid}/hidden?on=false", 200)
    assert pid in {p["id"] for p in sara("GET", f"{FEST}/album", 200)["photos"]}


def test_a_retried_upload_is_one_photo(as_):
    sara, body = as_("sara"), {"data": picture((60, 60))}
    a, b = (sara("POST", f"{FEST}/album", 201, json=body, headers={"Idempotency-Key": "once-please"}) for _ in range(2))
    assert a == b


def test_chat_is_for_the_crew_and_a_check_counts_answers(as_):
    ananya, kavya, zoya = as_("ananya"), as_("kavya"), as_("zoya")
    zoya("GET", f"{FEST}/chat", 403)
    zoya("POST", f"{FEST}/chat", 403, json={"text": "hello"})
    kavya("POST", f"{FEST}/chat", 422, json={"text": "   "})
    kavya("POST", f"{FEST}/chat", 403, json={"text": "All OK?", "is_check": True})
    mid = ananya("POST", f"{FEST}/chat", 201, json={"text": "All OK?", "is_check": True})["id"]
    assert unread(kavya, "All OK?")
    kavya("POST", f"{FEST}/chat/{mid}/answer", 200, json={"ok": True})
    for _ in range(2):
        kavya("POST", f"{FEST}/chat/{mid}/answer", 200, json={"ok": False})
    said = ananya("GET", f"{FEST}/chat", 200)[-1]["answers"]
    assert said == [{"id": 2, "name": "Kavya Nair", "ok": False}] and len(unread(ananya, "Kavya Nair needs a hand")) == 1
    kavya("DELETE", f"{FEST}/chat/{mid}", 403)
    ananya("DELETE", f"{FEST}/chat/{mid}", 200)


def test_a_delay_reaches_guests_and_replaces_the_last_one(as_):
    ananya, sara = as_("ananya"), as_("sara")
    items = ananya("GET", f"{FEST}/schedule", 200)
    keynote = next(i for i in items if i["title"].startswith("Keynote"))
    for m in (10, 20):
        ananya("POST", f"{FEST}/schedule/{keynote['id']}/shift", 200, json={"minutes": m, "apply": True})
    shown = sara("GET", f"{FEST}/alerts", 200)
    assert [a["title"] for a in shown] == [f"“{keynote['title']}” starts 20 min later"]
    assert len(unread(sara, "starts 20 min later")) == 1


def test_an_emergency_tells_everyone_once(as_):
    ananya, sara, zoya = as_("ananya"), as_("sara"), as_("zoya")
    sara("POST", f"{FEST}/alerts", 403, json={"kind": "emergency", "title": "Fire"})
    aid = ananya("POST", f"{FEST}/alerts", 201, json={"kind": "emergency", "title": "Clear the hall", "body": "Use the east doors."})["id"]
    note = unread(sara, "Emergency: Clear the hall")
    assert len(note) == 1 and note[0]["needs_ack"] and not unread(zoya, "Emergency")  # Zoya has no ticket
    assert as_()("GET", "/public/events/campus-technology-fest-2027", 200)["alerts"][0]["kind"] == "emergency"
    ananya("POST", f"{FEST}/alerts/{aid}/clear", 200)
    assert sara("GET", f"{FEST}/alerts", 200) == []


def test_a_guest_can_call_for_help(as_):
    zoya, ananya = as_("zoya"), as_("ananya")
    iid = zoya("POST", f"{FEST}/help/urgent", 201, json={"what": "hurt", "where": "Lunch lawn"})["id"]
    note = unread(ananya, "Someone's hurt: Lunch lawn")[0]
    assert note["needs_ack"] and ananya("GET", f"/incidents/{iid}", 200)["severity"] == "critical"
    zoya("GET", f"/incidents/{iid}", 403)
    zoya("POST", "/events/4/help/urgent", 409, json={"what": "hurt", "where": "Bench"})  # not running


def test_complaints_stay_private_and_can_be_anonymous(as_, db):
    zoya, ananya, kavya = as_("zoya"), as_("ananya"), as_("kavya")
    cid = zoya("POST", f"{FEST}/complaints", 201, headers={"Idempotency-Key": "secret-one"},
               json={"about": "people", "text": "A volunteer was rude to me.", "anonymous": True})["id"]
    assert db.get(Complaint, cid).user_id is None
    assert db.scalar(select(IdempotencyKey).where(IdempotencyKey.key == "secret-one")) is None
    assert zoya("GET", f"{FEST}/help", 200)["mine"] == [] and kavya("GET", f"{FEST}/help", 200)["inbox"] is None
    box = ananya("GET", f"{FEST}/help", 200)["inbox"]
    assert next(c for c in box if c["id"] == cid)["by"] is None
    named = zoya("POST", f"{FEST}/complaints", 201, json={"about": "food", "text": "Lunch ran out early."})["id"]
    kavya("POST", f"{FEST}/complaints/{named}", 403, json={"status": "sorted", "reply": "ok"})
    ananya("POST", f"{FEST}/complaints/{named}", 422, json={"status": "sorted"})
    ananya("POST", f"{FEST}/complaints/{named}", 200, json={"status": "sorted", "reply": "More is on the way."})
    assert unread(zoya, "Your complaint is sorted")[0]["body"] == "More is on the way."


def test_ticks_go_on_and_come_off(as_):
    ananya = as_("ananya")
    i = next(i for i in ananya("GET", f"{FEST}/schedule", 200) if i["status"] == "scheduled")["id"]
    as_("kavya")("POST", f"{FEST}/schedule/{i}/status", 403, json={"status": "done"})
    for s in ("done", "live", "done"):
        ananya("POST", f"{FEST}/schedule/{i}/status", 200, json={"status": s})
    ananya("POST", f"{FEST}/schedule/{i}/status", 409, json={"status": "cancelled"})


def test_stamps_come_from_what_happened(as_):
    zoya = as_("zoya")
    live = next(i for i in zoya("GET", f"{FEST}/schedule", 200) if i["status"] == "live")["id"]
    got = lambda: {s["key"] for s in zoya("GET", f"{FEST}/fun", 200)["stamps"] if s["got"]}
    assert got() == set()
    zoya("POST", f"{FEST}/schedule/{live}/cheer", 403, json={"count": 5})
    zoya("POST", f"{FEST}/register", 201)
    zoya("POST", f"{FEST}/schedule/{live}/cheer", 200, json={"count": 40})
    assert zoya("POST", f"{FEST}/schedule/{live}/cheer", 200, json={"count": 40})["mine"] == 50
    zoya("PUT", f"{FEST}/vibe", 200, json={"vibe": "electric", "note": "Loved it"})
    fun = zoya("GET", f"{FEST}/fun", 200)
    assert got() == {"ticket", "cheer"} and fun["vibes"] == {"electric": 1} and fun["notes"] == []
    assert as_("ananya")("GET", f"{FEST}/fun", 200)["notes"] == ["Loved it"]


def test_the_last_place_in_a_squad_goes_to_one_person(as_):
    nikhil = as_("nikhil")
    nikhil("POST", f"{FEST}/squads/leave", 200)
    sid = nikhil("POST", f"{FEST}/squads", 201, json={"name": "Two of us", "meet": "By the gate", "size": 2})["id"]
    callers = [as_(n) for n in ("lakshmi", "dev", "fatima")]
    with ThreadPoolExecutor(3) as pool:
        codes = sorted(pool.map(lambda c: c("POST", f"{FEST}/squads/{sid}/join").status_code, callers))
    assert codes == [200, 409, 409]
    outside = next(s for s in as_("sara")("GET", f"{FEST}/squads", 200) if s["id"] == sid)
    assert outside["count"] == 2 and outside["people"] == []  # names are for the squad


def test_avatars_are_choices_not_free_text(as_):
    zoya, look = as_("zoya"), {"skin": "#8A5434", "hair": "bun", "hc": "#231A16", "top": "#FF9330", "legs": "#3B3355", "extra": "cap"}
    zoya("PUT", "/me/look", 422, json=look | {"top": '"/><script>'})
    zoya("PUT", "/me/look", 422, json=look | {"hair": "crown"})
    zoya("PUT", "/me/look", 200, json=look)
    assert as_("kavya")("GET", "/looks", 200)["26"]["extra"] == "cap"
    zoya("DELETE", "/me/look", 200)
    assert "26" not in as_("kavya")("GET", "/looks", 200)
