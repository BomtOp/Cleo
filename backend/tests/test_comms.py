"""Tests for targeted broadcasts, Web Push subscriptions, live Q&A/polls, shift handover notes, and calendar/WhatsApp exports."""
import base64
import os

import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from sqlalchemy import select

from app.models import Notification, PushSubscription, User
from app.services import push


def _fest(ananya):
    return next(e for e in ananya("GET", "/events", 200) if e["status"] == "live")


def test_targeted_broadcast_read_receipts_and_ping(as_):
    ananya, zoya, kavya = as_("ananya"), as_("zoya"), as_("kavya")
    e = _fest(ananya)

    # Ananya sends a crew-only broadcast
    res = ananya("POST", f"/events/{e['id']}/alerts", 201, json={
        "kind": "news",
        "audience": "crew",
        "title": "Sound check moved to 4 PM",
        "body": "Report to the main stage 15 minutes early.",
    })
    alert_id = res["id"]

    # Organiser sees receipt counts and unacked list
    alerts = ananya("GET", f"/events/{e['id']}/alerts", 200)
    a = next(x for x in alerts if x["id"] == alert_id)
    assert a["audience"] == "crew"
    assert a["total_recipients"] >= 2
    assert a["acked_count"] == 1  # sender auto-acked
    assert len(a["unacked"]) == a["total_recipients"] - 1

    # Kavya (crew) acknowledges
    kavya("POST", f"/events/{e['id']}/alerts/{alert_id}/ack", 200)
    alerts_after = ananya("GET", f"/events/{e['id']}/alerts", 200)
    a2 = next(x for x in alerts_after if x["id"] == alert_id)
    assert a2["acked_count"] == 2

    # Organiser pings remaining unacked recipients
    pinged = ananya("POST", f"/events/{e['id']}/alerts/{alert_id}/ping", 200)
    assert pinged["pinged"] == a2["total_recipients"] - 2

    # Zoya (guest) cannot ping
    assert zoya("POST", f"/events/{e['id']}/alerts/{alert_id}/ping").status_code == 403


def test_web_push_subscription_lifecycle(as_):
    zoya = as_("zoya")
    pk = zoya("GET", "/push/public-key", 200)["public_key"]
    assert len(pk) == 87 and zoya("GET", "/push/public-key", 200)["public_key"] == pk  # made once, then kept

    assert zoya("GET", "/push/status", 200)["subscribed"] is False
    sub = {
        "endpoint": "https://fcm.googleapis.com/fcm/send/1234567890",
        "p256dh": "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
        "auth": "tBHItJI5svbpez7KI4CCXg",
    }
    zoya("POST", "/push/subscribe", 201, json=sub)
    assert zoya("GET", "/push/status", 200)["subscribed"] is True

    zoya("POST", "/push/unsubscribe", 200, json={"endpoint": sub["endpoint"]})
    assert zoya("GET", "/push/status", 200)["subscribed"] is False


def test_live_speaker_qa_and_audience_polls(as_):
    ananya, zoya, dev = as_("ananya"), as_("zoya"), as_("dev")
    e = _fest(ananya)

    # Zoya asks a live question
    q_res = zoya("POST", f"/events/{e['id']}/qa/questions", 201, json={
        "text": "Will the slides and code repo be shared after the keynote?",
    })
    qid = q_res["id"]

    # Dev upvotes it; toggling again removes vote
    assert dev("POST", f"/events/{e['id']}/qa/questions/{qid}/vote", 200)["voted"] is True
    board = zoya("GET", f"/events/{e['id']}/qa", 200)
    q = next(x for x in board["questions"] if x["id"] == qid)
    assert q["votes"] == 2  # Zoya (auto) + Dev

    # Only organiser can mark it live/answered
    assert zoya("POST", f"/events/{e['id']}/qa/questions/{qid}/status", json={"status": "live"}).status_code == 403
    ananya("POST", f"/events/{e['id']}/qa/questions/{qid}/status", 200, json={"status": "live"})
    ananya("POST", f"/events/{e['id']}/qa/questions/{qid}/status", 200, json={"status": "answered"})

    # Organiser creates a live poll, attendees vote, organiser closes it
    p_res = ananya("POST", f"/events/{e['id']}/qa/polls", 201, json={
        "question": "Which workshop track next?",
        "options": ["AI Agents", "Systems Design", "Mobile UI"],
    })
    pid = p_res["id"]
    zoya("POST", f"/events/{e['id']}/qa/polls/{pid}/vote", 200, json={"option_index": 0})
    dev("POST", f"/events/{e['id']}/qa/polls/{pid}/vote", 200, json={"option_index": 2})

    board2 = zoya("GET", f"/events/{e['id']}/qa", 200)
    poll = next(x for x in board2["polls"] if x["id"] == pid)
    assert poll["counts"] == [1, 0, 1]
    assert poll["my_vote"] == 0

    ananya("POST", f"/events/{e['id']}/qa/polls/{pid}/close", 200)
    assert zoya("POST", f"/events/{e['id']}/qa/polls/{pid}/vote", json={"option_index": 1}).status_code == 409


def test_shift_handover_notes(as_):
    ananya, zoya = as_("ananya"), as_("zoya")
    e = _fest(ananya)
    tasks = ananya("GET", f"/events/{e['id']}/plan", 200)["tasks"]
    tid = tasks[0]["id"]

    # Unrelated guest cannot read or post handover notes
    assert zoya("GET", f"/events/{e['id']}/tasks/{tid}/notes").status_code == 403

    # Organiser leaves an urgent handover note
    n_res = ananya("POST", f"/events/{e['id']}/tasks/{tid}/notes", 201, json={
        "text": "Mic 2 battery is low — spare AAs are in the green box.",
        "urgent": True,
    })
    nid = n_res["id"]

    notes = ananya("GET", f"/events/{e['id']}/tasks/{tid}/notes", 200)
    assert len(notes) == 1
    assert notes[0]["urgent"] is True
    assert notes[0]["resolved"] is False

    ananya("POST", f"/events/{e['id']}/tasks/{tid}/notes/{nid}/resolve", 200)
    notes2 = ananya("GET", f"/events/{e['id']}/tasks/{tid}/notes", 200)
    assert notes2[0]["resolved"] is True


def test_calendar_ics_and_whatsapp_summary(as_):
    ananya, guest = as_("ananya"), as_()
    e = _fest(ananya)

    ics = guest("GET", f"/public/events/{e['slug']}/calendar.ics")
    assert ics.status_code == 200
    assert "text/calendar" in ics.headers["content-type"]
    assert "BEGIN:VCALENDAR" in ics.text
    assert f"SUMMARY:{e['name']}" in ics.text

    wa = guest("GET", f"/public/events/{e['slug']}/whatsapp", 200)
    assert f"*{e['name']}*" in wa["text"]
    assert f"/e/{e['slug']}" in wa["text"]


# ---- who can read a message

@pytest.mark.parametrize("audience, readers", [
    ("organisers", {"ananya"}), ("crew", {"ananya", "kavya"}), ("everyone", {"ananya", "kavya", "zoya", None})])
def test_a_message_is_only_shown_to_its_group(as_, audience, readers):
    ananya = as_("ananya")
    e = _fest(ananya)
    ananya("POST", f"/events/{e['id']}/alerts", 201, json={"kind": "news", "audience": audience, "title": "The cash box is short"})
    for name in ("ananya", "kavya", "zoya", None):
        path = f"/events/{e['id']}/alerts" if name else f"/public/events/{e['slug']}"
        seen = as_(name)("GET", path, 200)
        assert any(a["title"] == "The cash box is short" for a in (seen if name else seen["alerts"])) == (name in readers), name


def test_only_organisers_see_who_has_not_answered(as_):
    ananya, kavya = as_("ananya"), as_("kavya")
    e = _fest(ananya)
    ananya("POST", f"/events/{e['id']}/alerts", 201, json={"kind": "news", "audience": "crew", "title": "Sound check at four"})
    assert "unacked" in ananya("GET", f"/events/{e['id']}/alerts", 200)[0]
    assert not {"unacked", "audience", "acked_count"} & kavya("GET", f"/events/{e['id']}/alerts", 200)[0].keys()


def test_a_private_message_is_not_quoted_in_the_history(as_):
    ananya, kavya = as_("ananya"), as_("kavya")
    e = _fest(ananya)
    ananya("POST", f"/events/{e['id']}/alerts", 201, json={"kind": "news", "audience": "organisers", "title": "The cash box is short"})
    assert "cash box" not in kavya("GET", f"/events/{e['id']}/replay").text


def test_someone_outside_the_group_cannot_confirm(as_):
    ananya, zoya = as_("ananya"), as_("zoya")
    e = _fest(ananya)
    a = ananya("POST", f"/events/{e['id']}/alerts", 201, json={"kind": "news", "audience": "organisers", "title": "Short meeting"})["id"]
    zoya("POST", f"/events/{e['id']}/alerts/{a}/ack", 404)


def test_one_team_can_be_told(as_):
    ananya = as_("ananya")
    e = _fest(ananya)
    teams = ananya("GET", f"/events/{e['id']}/alerts/teams", 200)
    assert "Stage" in teams
    ananya("POST", f"/events/{e['id']}/alerts", 201, json={"kind": "news", "audience": "team:Stage", "title": "Curtain at five"})
    a = ananya("GET", f"/events/{e['id']}/alerts", 200)[0]
    assert a["title"] == "Curtain at five" and 0 < a["total_recipients"] < 10


def test_an_empty_group_is_refused(as_):
    ananya = as_("ananya")
    e = _fest(ananya)
    ananya("POST", f"/events/{e['id']}/alerts", 409, json={"kind": "news", "audience": "team:Nobody", "title": "Anyone there"})


def test_got_it_in_the_inbox_counts_and_settles_reminders(as_):
    ananya, kavya = as_("ananya"), as_("kavya")
    e = _fest(ananya)
    a = ananya("POST", f"/events/{e['id']}/alerts", 201, json={"kind": "news", "audience": "crew", "title": "Sound check at four"})["id"]
    before = ananya("GET", f"/events/{e['id']}/alerts", 200)[0]
    ananya("POST", f"/events/{e['id']}/alerts/{a}/ping", 200)
    about = lambda: [n for n in kavya("GET", "/notifications", 200)["items"] if "Sound check" in n["title"]]
    assert len(about()) == 2 and all(n["needs_ack"] and not n["acked_at"] for n in about())
    kavya("POST", f"/notifications/{about()[0]['id']}/ack", 200)
    assert all(n["acked_at"] for n in about())
    after = ananya("GET", f"/events/{e['id']}/alerts", 200)[0]
    assert after["acked_count"] == before["acked_count"] + 1
    assert ananya("POST", f"/events/{e['id']}/alerts/{a}/ping", 200)["pinged"] == len(after["unacked"])


def test_news_for_everyone_asks_nobody_to_confirm(as_):
    ananya = as_("ananya")
    e = _fest(ananya)
    ananya("POST", f"/events/{e['id']}/alerts", 201, json={"kind": "news", "title": "Lunch is served"})
    assert ananya("GET", f"/events/{e['id']}/alerts", 200)[0]["total_recipients"] == 0


# ---- push

@pytest.mark.parametrize("url", [
    "http://fcm.googleapis.com/x/123", "https://127.0.0.1/abcdef", "https://fcm.googleapis.com.evil.test/x", "https://fcm.googleapis.com@evil.test/x",
    "https://evilfcm.googleapis.com.test/", "https://fcm.googleapis.com:8000/x"])
def test_push_only_goes_to_real_push_services(as_, url):
    as_("zoya")("POST", "/push/subscribe", 422, json={"endpoint": url, "p256dh": "x" * 20, "auth": "y" * 20})


def _browser(zoya):
    b64 = lambda raw: base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
    key = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    zoya("GET", "/push/public-key", 200)
    zoya("POST", "/push/subscribe", 201, json={"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "p256dh": b64(key), "auth": b64(os.urandom(16))})


@pytest.mark.parametrize("status, kept", [(201, True), (500, True), (410, False)])
def test_a_message_is_pushed_once_and_dead_browsers_are_forgotten(as_, db, monkeypatch, status, kept):
    _browser(as_("zoya"))
    posts = []

    def post(url, **k):  # everything up to the network is real: the encryption and the signature
        posts.append((url, k))
        r = __import__("requests").Response()
        r.status_code, r._content = status, b""
        return r

    monkeypatch.setattr("pywebpush.requests.post", post)
    zoya = db.scalar(select(User).where(User.email == "zoya@demo.cleo"))
    db.add(Notification(user_id=zoya.id, title="Doors open late", link="/events/1"))
    db.commit()
    push.push_out(db)
    push.push_out(db)
    db.commit()
    assert len(posts) == 1 and posts[0][0].startswith("https://fcm.googleapis.com/")
    assert b"Doors open late" not in posts[0][1]["data"] and "vapid" in str(posts[0][1]["headers"]).lower()
    assert bool(db.scalar(select(PushSubscription.id))) == kept


# ---- live questions

def test_questions_are_limited_and_can_be_removed(as_):
    ananya, zoya, dev = as_("ananya"), as_("zoya"), as_("dev")
    qa = f"/events/{_fest(ananya)['id']}/qa"
    ids = [zoya("POST", f"{qa}/questions", 201, json={"text": f"Question number {i}"})["id"] for i in range(6)]
    zoya("POST", f"{qa}/questions", 429, json={"text": "One more question"})
    dev("DELETE", f"{qa}/questions/{ids[0]}", 403)
    zoya("DELETE", f"{qa}/questions/{ids[0]}", 200)
    ananya("DELETE", f"{qa}/questions/{ids[1]}", 200)
    assert {q["id"] for q in zoya("GET", qa, 200)["questions"]}.isdisjoint(ids[:2])


def test_no_questions_or_polls_once_it_is_over(as_):
    ananya, zoya = as_("ananya"), as_("zoya")
    zoya("POST", "/events/3/qa/questions", 409, json={"text": "Is anyone still here"})


def test_a_poll_needs_different_choices(as_):
    ananya = as_("ananya")
    ananya("POST", f"/events/{_fest(ananya)['id']}/qa/polls", 422, json={"question": "Which one?", "options": ["Yes", " Yes "]})
