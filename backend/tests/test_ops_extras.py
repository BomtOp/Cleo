"""Tests for Mission Control, Fast Walk-in Door Counter, Global Quick Jump Search, My Schedule Bookmarks, and Event Recap."""


def _fest(ananya):
    return next(e for e in ananya("GET", "/events", 200) if e["status"] == "live")


def test_mission_control_and_fast_walk_in(as_):
    ananya, zoya = as_("ananya"), as_("zoya")
    e = _fest(ananya)

    # Guest cannot open Mission Control
    assert zoya("GET", f"/events/{e['id']}/mission-control").status_code == 403

    mc = ananya("GET", f"/events/{e['id']}/mission-control", 200)
    assert mc["event"]["id"] == e["id"]
    assert "door" in mc and "tasks" in mc and "radio" in mc

    # Organiser records a fast walk-in
    before = mc["door"]["checked_in"]
    w = ananya("POST", f"/events/{e['id']}/door/walk-in", 201)
    assert w["walk_ins"] == 1
    mc2 = ananya("GET", f"/events/{e['id']}/mission-control", 200)
    assert mc2["door"]["checked_in"] == before + 1


def test_global_quick_jump_search(as_):
    zoya = as_("zoya")
    res = zoya("GET", "/search?q=", 200)
    assert len(res["clubs"]) >= 1
    assert len(res["events"]) >= 1


def test_my_schedule_bookmarks_and_event_recap(as_):
    ananya, zoya = as_("ananya"), as_("zoya")
    e = _fest(ananya)
    sched = ananya("GET", f"/events/{e['id']}/schedule", 200)
    item_id = sched[0]["id"]

    # Zoya bookmarks a session
    r1 = zoya("POST", f"/events/{e['id']}/schedule/{item_id}/bookmark", 200)
    assert r1["bookmarked"] is True
    assert item_id in zoya("GET", f"/events/{e['id']}/my-schedule", 200)["bookmarked_ids"]

    # Recap reflects saved session
    recap = zoya("GET", f"/events/{e['id']}/recap", 200)
    assert recap["me"]["sessions_saved"] == 1
    assert recap["event_stats"]["incidents_resolved"] is None  # guest doesn't see internal ops stats

    # Organiser sees ops stats in recap
    org_recap = ananya("GET", f"/events/{e['id']}/recap", 200)
    assert org_recap["event_stats"]["incidents_resolved"] is not None

    # Toggling removes bookmark
    r2 = zoya("POST", f"/events/{e['id']}/schedule/{item_id}/bookmark", 200)
    assert r2["bookmarked"] is False


def test_every_walk_in_is_a_separate_person_and_uses_a_seat(as_):
    ananya, zoya = as_("ananya"), as_("zoya")
    e = _fest(ananya)
    mine = ananya("GET", "/me/tickets", 200)
    before = ananya("GET", f"/events/{e['id']}/mission-control", 200)["door"]
    for _ in range(3):
        ananya("POST", f"/events/{e['id']}/door/walk-in", 201)
    after = ananya("GET", f"/events/{e['id']}/mission-control", 200)["door"]
    assert after["checked_in"] == before["checked_in"] + 3
    assert ananya("GET", "/me/tickets", 200) == mine  # the organiser didn't become the guest
    assert zoya("POST", f"/events/{e['id']}/door/walk-in").status_code == 403
    assert ananya("DELETE", f"/events/{e['id']}/door/walk-in", 200)["checked_in"] == before["checked_in"] + 2  # a mis-tap


def test_walk_ins_stop_when_the_room_is_full(as_, db):
    from app.models import Event
    ananya = as_("ananya")
    e = _fest(ananya)
    door = ananya("GET", f"/events/{e['id']}/mission-control", 200)["door"]
    db.get(Event, e["id"]).capacity = door["confirmed"] + 1
    db.commit()
    ananya("POST", f"/events/{e['id']}/door/walk-in", 201)
    assert ananya("POST", f"/events/{e['id']}/door/walk-in").status_code == 409


def test_search_hides_events_that_are_not_announced(as_, db):
    from app.models import Event, Speaker
    ananya, zoya = as_("ananya"), as_("zoya")
    e = db.get(Event, _fest(ananya)["id"])
    e.status = "submitted"
    db.commit()
    said = db.query(Speaker).filter_by(event_id=e.id).first()
    assert e.id in [x["id"] for x in ananya("GET", f"/search?q={e.name}", 200)["events"]]
    found = zoya("GET", f"/search?q={e.name}", 200)
    assert e.id not in [x["id"] for x in found["events"]]
    if said:
        assert zoya("GET", f"/search?q={said.name}", 200)["speakers"] == []
    assert zoya("GET", "/search?q=%25", 200)["clubs"] == []  # a percent sign is a character, not "everything"


def test_recap_never_shows_a_hidden_idea_or_counts_unapproved_photos(as_, db):
    from app.models import Idea, Photo
    ananya, zoya = as_("ananya"), as_("zoya")
    e = _fest(ananya)
    uid = zoya("GET", "/me", 200)["id"]
    was = zoya("GET", f"/events/{e['id']}/recap", 200)["event_stats"]["photos"]
    db.add(Idea(event_id=e["id"], user_id=uid, text="something rude", hidden=True))
    p = db.query(Photo).filter_by(event_id=e["id"], kind="album", hidden=False, state="approved").first()
    p.state = "waiting"
    db.commit()
    stats = zoya("GET", f"/events/{e['id']}/recap", 200)["event_stats"]
    assert stats["top_idea"] != "something rude"
    assert stats["photos"] == was - 1
