"""Shared links, reviews, Ask Cleo, the suggestion box, speakers, permissions and payments."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from io import BytesIO
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import func, select, update

from app import worker
from app.core.config import settings
from app.core.db import now
from app.main import app
from app.models import Event, Extra, Payment, Registration, Review
from app.services import answers

FEST, FEST_PAGE = "/events/1", "/public/events/campus-technology-fest-2027"


def unread(caller, title: str) -> list[dict]:
    return [n for n in caller("GET", "/notifications", 200)["items"] if title in n["title"]]


def event(db, slug: str) -> Event:
    return db.scalar(select(Event).where(Event.slug == slug))


@pytest.fixture
def mic(db):
    """A paid event, two days from now, with one seat left."""
    e = event(db, "open-mic-night")
    e.capacity = db.scalar(select(func.count()).select_from(Registration).where(Registration.event_id == e.id, Registration.status == "confirmed")) + 1
    db.commit()
    return f"/events/{e.id}"


# ---- shared links

def test_a_shared_link_says_who_came_through_it(as_):
    zoya, nikhil, sara = as_("zoya"), as_("nikhil"), as_("sara")
    link = zoya("POST", f"{FEST}/share", 200)
    assert zoya("POST", f"{FEST}/share", 200)["code"] == link["code"]
    assert nikhil("POST", f"{FEST}/share", 200)["code"] != link["code"]
    for _ in range(3):  # one visitor refreshing
        as_()("POST", f"/public/share/{link['code']}/visit", 200)
    joel = as_("joel")
    joel("POST", f"{FEST}/register?by={link['code']}", 201)
    zoya("POST", f"{FEST}/register?by={link['code']}", 201)  # your own link doesn't count
    now_ = zoya("POST", f"{FEST}/share", 200)
    assert (now_["visits"], now_["joined"]) == (1, 1)
    sara("GET", f"{FEST}/shares", 403)
    assert {"name": "Zoya Fernandes", "visits": 1, "joined": 1}.items() <= next(r for r in as_("ananya")("GET", f"{FEST}/shares", 200) if r["name"].startswith("Zoya")).items()
    as_("zoya")("POST", "/events/5/share", 404)  # not announced yet


def test_public_news_has_a_page_and_private_news_does_not(as_, db):
    rehan = as_("rehan")
    rehan("POST", "/clubs/2/announcements", 201, json={"title": "Members only", "body": "Shh"})
    rehan("POST", "/clubs/2/announcements", 201, json={"title": "For all", "body": "Hi", "is_public": True, "event_id": 1})
    rehan("POST", "/clubs/2/announcements", 404, json={"title": "Not ours", "body": "Hi", "event_id": event(db, "pitch-night").id})
    top = rehan("GET", "/clubs/2", 200)["announcements"][:2]
    ids = {a["title"]: a["id"] for a in top}
    assert as_()("GET", f"/public/news/{ids['For all']}", 200)["event"]["slug"] == "campus-technology-fest-2027"
    as_()("GET", f"/public/news/{ids['Members only']}", 404)


# ---- reviews

def test_only_people_who_went_can_rate_and_only_once(as_, db):
    past = event(db, "code-sprint-2026").id
    zoya, ananya, farhan = as_("zoya"), as_("ananya"), as_("farhan")
    before = zoya("GET", f"/events/{past}/reviews", 200)
    zoya("PUT", f"/events/{past}/review", 200, json={"stars": 1, "text": "Hmm"})
    zoya("PUT", f"/events/{past}/review", 200, json={"stars": 5, "text": "Changed my mind"})
    after = zoya("GET", f"/events/{past}/reviews", 200)
    assert after["count"] == before["count"] + 1 and after["mine"]["stars"] == 5
    zoya("PUT", f"/events/{past}/review", 422, json={"stars": 6})
    farhan("PUT", f"/events/{past}/review", 403, json={"stars": 5})  # no ticket
    ananya("PUT", f"/events/{past}/review", 403, json={"stars": 5})  # ran it
    zoya("PUT", f"{FEST}/review", 403, json={"stars": 5})  # still on
    db.execute(update(Registration).where(Registration.event_id == past, Registration.user_id == 27).values(checked_in_at=None))
    db.commit()
    as_("nikhil")("PUT", f"/events/{past}/review", 403, json={"stars": 5})  # the others were scanned, this one wasn't
    assert as_()("GET", FEST_PAGE, 200)["club_rating"]["count"] == after["count"]


def test_organisers_cannot_bury_a_bad_review(as_, db):
    past = event(db, "code-sprint-2026").id
    bad = db.scalar(select(Review.id).where(Review.event_id == past, Review.stars == 3))
    ananya, office = as_("ananya"), as_("office")
    ananya("POST", f"/reviews/{bad}/judge?keep=false", 403)
    ananya("PUT", f"/reviews/{bad}/reply", 200, json={"text": "More plug points next time."})
    as_("rehan")("PUT", f"/reviews/{bad}/reply", 403, json={"text": "Not mine to answer"})
    for name in ("ananya", "ananya", "kavya", "arjun"):
        ananya("GET", f"/events/{past}/reviews", 200)
        as_(name)("POST", f"/reviews/{bad}/report", 200)
    assert bad not in [r["id"] for r in ananya("GET", f"/events/{past}/reviews", 200)["reviews"]]
    assert unread(office, "hidden after three reports")
    office("POST", f"/reviews/{bad}/judge?keep=true", 200)
    as_("farhan")("POST", f"/reviews/{bad}/report", 200)  # reports can't hide it again
    assert bad in [r["id"] for r in ananya("GET", f"/events/{past}/reviews", 200)["reviews"]]


# ---- ask Cleo

@pytest.mark.parametrize(("asked", "part"), [
    ("Will food be provided?", "Lunch on the lawn"), ("is there lunch", "Lunch on the lawn"), ("Is there going to be a DJ night?", "No DJ"),
    ("What is the dress code?", "Closed shoes"), ("what should i wear", "Closed shoes"), ("Are accommodation or transportation facilities available?", "single day"), ("Are accommodation or transportation facilities available?", "shuttle"),
    ("where can I stay overnight", "single day"), ("how do i get there by bus", "shuttle"), ("What is the event schedule?", "Next:"),
    ("when is the keynote", "Keynote: Software"), ("Who is Meera Krishnan?", "Chief Architect"), ("who are the speakers", "Imran Siddiqui"),
    ("what should I carry", "Water bottle"), ("How much is a ticket", "It's free"), ("are there seats left", "seats are left"),
    ("where is it", "Main Auditorium"), ("my friend fainted", "112")])
def test_cleo_answers_from_the_event(as_, asked, part):
    got = as_()("POST", f"{FEST_PAGE}/ask", 200, json={"text": asked})
    assert got["answer"] and part in got["answer"], got


def test_what_cleo_does_not_know_goes_to_the_organisers_once(as_):
    zoya, joel, ananya = as_("zoya"), as_("joel"), as_("ananya")
    ask = {"text": "Can I get my certificate online?"}
    assert not zoya("POST", f"{FEST}/ask", 200, json=ask)["sure"]
    q = zoya("POST", f"{FEST}/questions", 201, json=ask)["id"]
    assert joel("POST", f"{FEST}/questions", 201, json={"text": "can i get my certificate online"})["id"] == q
    assert len(unread(ananya, "certificate")) == 1
    assert not as_("sara")("GET", f"{FEST}/questions", 200)["waiting"][0]["text"].startswith("Can I get my")  # sees only her own
    top = next(w for w in ananya("GET", f"{FEST}/questions", 200)["waiting"] if w["id"] == q)
    assert top["people"] == 2
    zoya("PUT", f"{FEST}/questions/{q}", 403, json={"answer": "Yes"})
    ananya("PUT", f"{FEST}/questions/{q}", 200, json={"answer": "Yes, by email within a week."})
    assert unread(joel, "Answered") and unread(zoya, "Answered")
    assert "by email" in as_("nikhil")("POST", f"{FEST}/ask", 200, json={"text": "do we get a certificate?"})["answer"]


def test_claude_is_used_when_there_is_a_key_and_never_trusted_blindly(as_, monkeypatch):
    import anthropic

    said, seen = SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text="Yes, lunch is free.")]), []

    class Fake:
        def __init__(self, **_):
            self.beta = SimpleNamespace(messages=SimpleNamespace(create=self.create))

        def create(self, **kw):
            seen.append(kw)
            if isinstance(said, Exception):
                raise said
            return said

    monkeypatch.setattr(anthropic, "Anthropic", Fake)
    monkeypatch.setattr(settings, "anthropic_api_key", "test")
    zoya = as_("zoya")
    ask = lambda: zoya("POST", f"{FEST}/ask", 200, json={"text": "Will food be provided?"})
    assert ask()["by"] == "claude"
    sent = seen[0]["messages"][0]["content"]
    assert "Lunch on the lawn" in sent and "zoya" not in sent.lower() and "@" not in sent
    said.stop_reason = "refusal"
    assert ask()["by"] == "cleo"
    said = SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text="NOT_KNOWN")])
    assert "Lunch on the lawn" in ask()["answer"]
    said = anthropic.APITimeoutError(request=None)
    assert ask()["by"] == "cleo"


def test_different_questions_about_one_topic_stay_apart():
    assert answers.alike("Is there parking for bikes?", "Is there a bus or shuttle?") < 0.6
    assert answers.alike("Will food be provided?", "is there any food") >= 0.8


# ---- suggestion box

def test_swipes_rank_ideas_and_one_person_counts_once(as_):
    zoya, ananya = as_("zoya"), as_("ananya")
    first = zoya("GET", f"{FEST}/ideas", 200)
    assert first["open"] and len(first["deck"]) == 6 and first["ranked"] == []  # no peeking before swiping
    one = first["deck"][0]["id"]
    up = lambda: next(i["up"] for i in ananya("GET", f"{FEST}/ideas", 200)["ranked"] if i["id"] == one)
    start = up()
    with ThreadPoolExecutor(8) as pool:
        assert {r.status_code for r in pool.map(lambda _: zoya("PUT", f"/ideas/{one}/vote", json={"up": True}), range(8))} == {200}
    assert up() == start + 1
    zoya("PUT", f"/ideas/{one}/vote", 200, json={"up": False})
    assert up() == start
    zoya("DELETE", f"/ideas/{one}/vote", 200)
    for card in zoya("GET", f"{FEST}/ideas", 200)["deck"]:
        zoya("PUT", f"/ideas/{card['id']}/vote", 200, json={"up": True})
    done = zoya("GET", f"{FEST}/ideas", 200)
    assert done["deck"] == [] and [i["up"] for i in done["ranked"]] == sorted((i["up"] for i in done["ranked"]), reverse=True)
    assert "by" not in done["ranked"][0]


def test_ideas_have_limits_and_answers(as_):
    zoya, ananya, joel = as_("zoya"), as_("ananya"), as_("joel")
    mine = zoya("POST", f"{FEST}/ideas", 201, json={"text": "A slide from the balcony"})["id"]
    joel("POST", f"{FEST}/ideas", 409, json={"text": "a slide from  the BALCONY"})
    zoya("PUT", f"/ideas/{mine}/vote", 409, json={"up": True})
    joel("PUT", f"/ideas/{mine}/vote", 200, json={"up": True})
    zoya("POST", f"/ideas/{mine}/decide", 403, json={"status": "planned"})
    ananya("POST", f"/ideas/{mine}/decide", 200, json={"status": "planned", "reply": "A small one."})
    assert unread(zoya, "Your idea is happening") and unread(joel, "You asked for it")
    joel("PUT", f"/ideas/{mine}/vote", 409, json={"up": False})
    with ThreadPoolExecutor(8) as pool:
        got = [r.status_code for r in pool.map(lambda n: zoya("POST", f"{FEST}/ideas", json={"text": f"Idea number {n}"}), range(8))]
    assert got.count(201) == 4  # five each, counting the first
    ananya("PUT", f"{FEST}/ideas/box", 200, json={"open": False})
    joel("POST", f"{FEST}/ideas", 409, json={"text": "Too late now"})


# ---- speakers

def test_a_checked_badge_goes_when_the_links_change(as_):
    ananya, zoya = as_("ananya"), as_("zoya")
    base = {"name": "Asha Test", "kind": "speaker", "links": ["https://example.com/asha"], "session_ids": [3]}
    zoya("POST", f"{FEST}/speakers", 403, json=base)
    for bad in ("http://example.com", "javascript:alert(1)", "https://user:pass@example.com", "linkedin.com/in/x"):
        ananya("POST", f"{FEST}/speakers", 422, json=base | {"links": [bad]})
    sid = ananya("POST", f"{FEST}/speakers", 201, json=base)["id"]
    find = lambda: next(s for s in as_()("GET", FEST_PAGE, 200)["speakers"] if s["id"] == sid)
    assert not find()["checked"] and find()["sessions"][0]["id"] == 3
    ananya("POST", f"/speakers/{sid}/checked?on=true", 200)
    ananya("PUT", f"/speakers/{sid}", 200, json=base | {"bio": "New words"})
    assert find()["checked"]
    ananya("PUT", f"/speakers/{sid}", 200, json=base | {"links": ["https://example.com/someone-else"]})
    assert not find()["checked"]
    ananya("DELETE", f"/speakers/{sid}", 200)


# ---- permissions

def test_the_board_brings_every_yes_together(as_):
    rows = as_("ananya")("GET", f"{FEST}/permissions", 200)["rows"]
    assert {r["status"] for r in rows} == {"granted", "waiting", "denied"} and {r["from"] for r in rows} == {"team", "cleo"}
    assert any(r["title"] == "The event itself" and r["status"] == "granted" for r in rows)
    as_("zoya")("GET", f"{FEST}/permissions", 403)


def test_only_the_person_asked_can_say_yes(as_):
    kavya, menon, ananya = as_("kavya"), as_("prof.menon"), as_("ananya")
    pid = kavya("POST", f"{FEST}/permissions", 201, json={"title": "Use the roof", "holder": "Kavya", "decider_id": 29})["id"]
    assert pid in [p["id"] for p in menon("GET", "/me/permissions", 200)]
    ananya("POST", f"/permissions/{pid}/decide", 403, json={"yes": True})
    menon("POST", f"/permissions/{pid}/decide", 422, json={"yes": False})
    menon("POST", f"/permissions/{pid}/decide", 200, json={"yes": False, "reason": "No railing up there."})
    menon("POST", f"/permissions/{pid}/decide", 409, json={"yes": True})
    assert unread(kavya, "said no")
    kavya("POST", f"/permissions/{pid}/again", 200, json={"detail": "Security will stand at the edge."})
    ananya("POST", f"/permissions/{pid}/nudge", 200)
    ananya("POST", f"/permissions/{pid}/nudge", 409)
    menon("POST", f"/permissions/{pid}/decide", 200, json={"yes": True})
    kavya("DELETE", f"/permissions/{pid}", 409)
    # Someone who isn't on Cleo: an organiser writes down the answer, and the board says who did.
    out = kavya("POST", f"{FEST}/permissions", 201, json={"title": "Street parking", "holder": "Everyone", "decider": "Traffic police"})["id"]
    kavya("POST", f"/permissions/{out}/decide", 403, json={"yes": True})
    ananya("POST", f"/permissions/{out}/decide", 200, json={"yes": True})
    row = next(r for r in ananya("GET", f"{FEST}/permissions", 200)["rows"] if r["id"] == out)
    assert row["written_by"] == "Ananya Rao" and row["decider"] == "Traffic police"


# ---- payments

def test_the_last_paid_seat_is_held_for_one_person(as_, mic, db):
    people = [as_(n) for n in ("zoya", "joel", "farhan", "kavya")]
    with ThreadPoolExecutor(4) as pool:
        got = [r.json() for r in pool.map(lambda c: c("POST", f"{mic}/register"), people)]
    assert sorted(g["status"] for g in got) == ["held", "waitlisted", "waitlisted", "waitlisted"]
    n = next(i for i, g in enumerate(got) if g["status"] == "held")
    winner, pid = people[n], got[n]["payment"]["id"]
    assert got[n]["code"] is None  # no ticket before the money
    people[n - 1]("POST", f"/me/payments/{pid}/pay", 404, json={"method": "upi"})
    assert winner("POST", f"/me/payments/{pid}/pay", 402, json={"method": "card", "decline": True})["code"] == "declined"
    assert "said no" in winner("GET", f"/me/payments/{pid}", 200)["problem"]
    with ThreadPoolExecutor(6) as pool:  # an impatient thumb
        assert {r.status_code for r in pool.map(lambda _: winner("POST", f"/me/payments/{pid}/pay", json={"method": "upi"}), range(6))} == {200}
    assert len(unread(winner, "Paid:")) == 1
    ticket = next(t for t in winner("GET", "/me/tickets", 200) if t["status"] == "confirmed" and t["code"] and t["payment"])
    assert ticket["payment"]["status"] == "paid"
    # Giving it up pays them back and holds the seat for whoever waited longest.
    winner("DELETE", f"{mic}/register", 200)
    assert winner("GET", f"/me/payments/{pid}", 200)["status"] == "refunded"
    db.expire_all()
    states = db.scalars(select(Registration.status).where(Registration.event_id == int(mic.split("/")[-1]))).all()
    assert states.count("held") == 1 and states.count("waitlisted") == 2


def test_an_unpaid_seat_goes_to_the_next_person(as_, mic, db):
    zoya, joel = as_("zoya"), as_("joel")
    pid = zoya("POST", f"{mic}/register", 201)["payment"]["id"]
    assert joel("POST", f"{mic}/register", 201)["status"] == "waitlisted"
    db.execute(update(Payment).where(Payment.id == pid).values(holds_until=now() - timedelta(seconds=1)))
    db.commit()
    assert zoya("POST", f"/me/payments/{pid}/pay", 409, json={"method": "upi"})["code"] == "too_late"
    held = next(p for p in joel("GET", "/me/payments", 200) if p["status"] == "pending")
    assert unread(joel, "A seat opened up")
    db.execute(update(Payment).where(Payment.id == held["id"]).values(holds_until=now() - timedelta(seconds=1)))
    db.commit()
    assert worker.free_unpaid_seats(db) == 1  # and the clock does it when nobody is looking
    db.commit()
    assert zoya("POST", f"{mic}/register", 201)["status"] == "held"


def test_the_price_someone_saw_is_the_price_they_pay(as_, db):
    mihir = as_("mihir")
    e = event(db, "open-mic-night").id
    pay = as_("zoya")("POST", f"/events/{e}/register", 201)["payment"]
    mihir("PATCH", f"/events/{e}", 200, json={"price": 500})
    assert as_("zoya")("POST", f"/me/payments/{pay['id']}/pay", 200, json={"method": "upi"})["amount"] == 99
    as_("zoya")("PATCH", f"/events/{e}", 403, json={"price": 0})
    mihir("PATCH", f"/events/{e}", 422, json={"price": -1})
    mihir("POST", f"/events/{e}/status", 200, json={"to": "cancelled", "reason": "The hall flooded"})
    assert as_("zoya")("GET", f"/me/payments/{pay['id']}", 200)["status"] == "refunded"


def test_extras_run_out_and_a_receipt_works_once(as_, db):
    ananya = as_("ananya")
    x = ananya("POST", f"{FEST}/extras", 201, json={"name": "Badge", "price": 20, "stock": 2})["id"]
    people = [as_(n) for n in ("zoya", "joel", "farhan", "sara")]
    with ThreadPoolExecutor(4) as pool:
        got = [r for r in pool.map(lambda c: (c, c("POST", f"{FEST}/extras/{x}/buy")), people)]
    won = [(c, r.json()["payment_id"]) for c, r in got if r.status_code == 201]
    assert len(won) == 2 and {r.status_code for _, r in got} == {201, 409}
    buyer, pid = won[0]
    code = buyer("GET", f"/me/payments/{pid}", 200)["code"]
    ananya("POST", f"{FEST}/hand-over", 404, json={"code": code})  # not paid yet
    buyer("POST", f"/me/payments/{pid}/pay", 200, json={"method": "wallet"})
    won[1][0]("POST", f"/me/payments/{won[1][1]}/drop", 200)
    assert next(i for i in as_("zoya")("GET", f"{FEST}/extras", 200) if i["id"] == x)["left"] == 1
    before = ananya("GET", f"{FEST}/payments", 200)["total"]
    as_("zoya")("POST", f"{FEST}/hand-over", 403, json={"code": code})  # a guest; the buyer may be on the crew
    ananya("POST", f"{FEST}/hand-over", 200, json={"code": code.lower()})
    ananya("POST", f"{FEST}/hand-over", 409, json={"code": code})
    ananya("POST", f"{FEST}/payments/{pid}/refund", 409, json={"reason": "Too late"})
    other = next(p for p in ananya("GET", f"{FEST}/payments", 200)["payments"] if p["label"].startswith("Fest T-shirt"))
    as_("kavya")("POST", f"{FEST}/payments/{other['id']}/refund", 403, json={"reason": "Not my call"})
    ananya("POST", f"{FEST}/payments/{other['id']}/refund", 200, json={"reason": "Wrong size"})
    after = ananya("GET", f"{FEST}/payments", 200)
    assert after["total"] == before - 249 == ananya("GET", f"{FEST}/budget", 200)["tickets"]
    assert db.scalar(select(func.count()).select_from(Extra)) == 3


def test_being_allowed_to_bring_something_is_not_guessed(as_):
    zoya = as_("zoya")
    assert zoya("POST", f"{FEST}/ask", 200, json={"text": "Can I bring my pet iguana?"})["answer"] is None
    assert "Water bottle" in zoya("POST", f"{FEST}/ask", 200, json={"text": "Can I bring a water bottle?"})["answer"]
    assert "College ID" in zoya("POST", f"{FEST}/ask", 200, json={"text": "What should I bring?"})["answer"]


def test_a_shared_link_has_a_picture():
    client = TestClient(app)
    for story, shape in ((False, (1200, 630)), (True, (1080, 1920))):
        r = client.get(f"/public/events/campus-technology-fest-2027/card.jpg?story={story}")
        assert r.status_code == 200 and Image.open(BytesIO(r.content)).size == shape
    assert client.get("/public/events/campus-photo-walk/card.jpg").status_code == 404  # not approved, so not public


def test_a_bad_link_says_what_is_wrong(as_):
    assert "https://" in as_("ananya")("POST", f"{FEST}/speakers", 422, json={"name": "Someone", "links": ["javascript:alert(1)"]})["message"]
