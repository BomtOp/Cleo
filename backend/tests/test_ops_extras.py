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
    assert w["ticket_code"].startswith("WALK-")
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
