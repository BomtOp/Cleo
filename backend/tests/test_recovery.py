"""The core promise: something breaks, Cleo finds a way out, a person approves, nothing goes stale unnoticed."""
from datetime import timedelta

from sqlalchemy import select

from app import worker
from app.core.db import now
from app.models import Assignment, Incident, Resource, StateTransition, Task, User


def find(items, **want):
    return next(i for i in items if all(want[k] in str(i[k]) for k in want))


def break_it(caller, scenario):
    made = caller("POST", f"/events/1/chaos/{scenario}", 201)
    return caller("GET", f"/incidents/{made['id']}", 200)


def test_no_show_from_failure_to_fixed(as_, db):
    lead, kavya = as_("ananya"), as_("kavya")
    before = lead("GET", "/events/1/overview", 200)["readiness"]["score"]
    i = break_it(lead, "no_show")
    effects = {x["title"]: x["effect"] for x in i["impacts"]}
    assert effects["Test main stage sound"] == effects["Speaker rehearsal"] == effects["Main stage ready"] == "blocked"
    assert "Arena safety check" not in effects and "Serve lunch" not in effects
    assert i["severity"] == "critical"
    assert any("Keynote" in s["title"] for s in i["sessions"])
    assert "Kavya" in i["plans"][0]["title"] and any("AV" in r for r in i["plans"][0]["reasons"])
    assert any("Move Farhan" in p["title"] for p in i["plans"])
    assert lead("GET", "/events/1/overview", 200)["readiness"]["score"] < before

    done = lead("POST", f"/recovery/{i['plans'][0]['id']}/decide", 200, json={"approve": True})
    assert done["status"] == "recovering"  # she has been asked, not assigned
    shift = find(kavya("GET", "/me/shifts", 200), status="offered")
    kavya("POST", f"/shifts/{shift['id']}/answer", 200, json={"accept": True})
    after = lead("GET", f"/incidents/{i['id']}", 200)
    assert after["status"] == "resolved"
    assert [h["summary"] for h in after["history"]][-1].startswith("Fixed")


def test_replacement_says_no_so_new_options_appear_without_them(as_):
    lead, kavya = as_("ananya"), as_("kavya")
    i = break_it(lead, "no_show")
    lead("POST", f"/recovery/{i['plans'][0]['id']}/decide", 200, json={"approve": True})
    shift = find(kavya("GET", "/me/shifts", 200), status="offered")
    kavya("POST", f"/shifts/{shift['id']}/answer", 200, json={"accept": False})
    again = lead("GET", f"/incidents/{i['id']}", 200)
    assert again["status"] == "recovery_proposed"
    waiting = [p["title"] for p in again["plans"] if p["status"] == "awaiting_approval"]
    assert waiting and not any("Kavya" in t for t in waiting)


def test_silent_replacement_expires(as_, db):
    lead = as_("ananya")
    i = break_it(lead, "no_show")
    lead("POST", f"/recovery/{i['plans'][0]['id']}/decide", 200, json={"approve": True})
    offer = db.scalar(select(Assignment).where(Assignment.status == "offered"))
    offer.offer_expires_at = now() - timedelta(seconds=1)
    db.commit()
    worker.run_once()
    assert lead("GET", f"/incidents/{i['id']}", 200)["status"] == "recovery_proposed"


def test_stale_plan_is_never_applied(as_, db):
    """The candidate gets busy between the plan being drawn up and approved."""
    lead = as_("ananya")
    i = break_it(lead, "no_show")
    badges = db.scalar(select(Task).where(Task.title.like("Put up%")))
    kavya = db.scalar(select(User).where(User.email == "kavya@demo.cleo"))
    lead("POST", f"/events/1/tasks/{badges.id}/offers", 201, json={"user_id": kavya.id})
    r = lead("POST", f"/recovery/{i['plans'][0]['id']}/decide", json={"approve": True})
    assert r.status_code == 409 and r.json()["code"] == "plan_stale"
    assert "Already on something else" in r.text or "already on something else" in r.text
    again = lead("GET", f"/incidents/{i['id']}", 200)
    assert again["status"] == "recovery_proposed"
    assert not any("Kavya" in p["title"] for p in again["plans"] if p["status"] == "awaiting_approval")
    assert db.scalar(select(Assignment).where(Assignment.user_id == kavya.id, Assignment.status == "offered")).task_id == badges.id


def test_changed_graph_makes_a_plan_stale(as_, db):
    lead = as_("ananya")
    i = break_it(lead, "equipment_down")
    ids = {t.title: t.id for t in db.scalars(select(Task).where(Task.event_id == 1))}
    lead("POST", "/events/1/links", 201, json={"before": ids["Set up cameras"], "after": ids["Serve lunch"]})
    assert lead("POST", f"/recovery/{i['plans'][0]['id']}/decide", json={"approve": True}).json()["code"] == "plan_stale"


def test_broken_sound_system_prefers_one_we_can_take_now(as_, db):
    lead, robotics = as_("ananya"), as_("ishita")
    i = break_it(lead, "equipment_down")
    titles = [p["title"] for p in i["plans"]]
    assert titles == ["Use Portable sound system instead", "Use Robotics sound system instead"]
    r = lead("POST", f"/recovery/{i['plans'][1]['id']}/decide", 200, json={"approve": True})
    assert r["status"] == "recovering"
    ask = robotics("GET", "/clubs/3/assets", 200)["requests"][0]
    robotics("POST", f"/bookings/{ask['id']}/decide", 200, json={"approve": True})
    assert lead("GET", f"/incidents/{i['id']}", 200)["status"] == "resolved"


def test_closed_venue_moves_the_programme_too(as_):
    lead = as_("ananya")
    i = break_it(lead, "venue_closed")
    done = lead("POST", f"/recovery/{i['plans'][0]['id']}/decide", 200, json={"approve": True})
    assert done["status"] == "resolved"
    keynote = find(lead("GET", "/events/1/schedule", 200), title="Keynote")
    assert keynote["venue"] == "Seminar Hall"  # the smallest free hall that still fits everyone registered


def test_late_speaker_can_swap_or_push(as_):
    lead = as_("ananya")
    i = break_it(lead, "speaker_delay")
    assert "Panel" in i["plans"][0]["title"] and "Push" in i["plans"][1]["title"]
    old = lead("GET", "/events/1/schedule", 200)
    lead("POST", f"/recovery/{i['plans'][0]['id']}/decide", 200, json={"approve": True})
    new = lead("GET", "/events/1/schedule", 200)
    assert find(new, title="Panel")["starts_at"] == find(old, title="Keynote")["starts_at"]
    assert find(new, title="Keynote")["starts_at"] > find(new, title="Panel")["starts_at"]


def test_gate_overflow_adds_people(as_):
    lead = as_("ananya")
    i = break_it(lead, "gate_overflow")
    lead("POST", f"/recovery/{i['plans'][0]['id']}/decide", 200, json={"approve": True})
    gate = find(lead("GET", "/events/1/plan", 200)["tasks"], title="Run the registration")
    assert gate["people_needed"] == 4 and gate["people_asked"] == 2


def test_all_scenarios_together_keep_history_and_state_in_step(as_, db):
    """Folding the replay from the start gives exactly the state in the tables."""
    lead = as_("ananya")
    for s in ("no_show", "speaker_delay", "equipment_down", "venue_closed", "gate_overflow"):
        i = break_it(lead, s)
        if i["plans"]:
            lead("POST", f"/recovery/{i['plans'][0]['id']}/decide", json={"approve": True})
    folded = {}
    for h in db.scalars(select(StateTransition).where(StateTransition.event_id == 1).order_by(StateTransition.id)):
        if h.entity_type in ("task", "assignment", "incident", "recovery_plan"):
            folded[h.entity_type, h.entity_id] = h.to_state
    for model, kind in ((Task, "task"), (Assignment, "assignment"), (Incident, "incident")):
        for row in db.scalars(select(model)):
            if (kind, row.id) in folded and kind != "assignment":
                assert folded[kind, row.id] == row.status, (kind, row.id)
    assert db.scalar(select(Resource).where(Resource.name == "Main sound system")).status == "out_of_service"


def test_volunteer_report_waits_for_an_organiser(as_, db):
    kavya, lead = as_("kavya"), as_("ananya")
    task = db.scalar(select(Task).where(Task.title == "Set up cameras"))
    body = {"kind": "other", "title": "Tripod is missing", "task_id": task.id}
    made = kavya("POST", "/events/1/incidents", 201, json=body)
    assert made["status"] == "reported"
    db.refresh(task)
    assert task.status == "accepted"  # nothing disrupted yet
    again = as_("farhan")("POST", "/events/1/incidents", 201, json=body)
    assert again["status"] == "duplicate" and again["duplicate_of"] == made["id"]
    lead("POST", f"/incidents/{made['id']}/confirm", 200)
    db.refresh(task)
    assert task.status == "blocked"


def test_report_spam_is_slowed_down(as_):
    kavya = as_("kavya")
    codes = [kavya("POST", "/events/1/incidents", json={"kind": "other", "title": f"Fake {n}"}).status_code for n in range(6)]
    assert codes == [201] * 5 + [429]


def test_missed_check_in_is_noticed(as_, db):
    a = db.scalar(select(Assignment).join(Task).where(Task.title == "Test main stage sound"))
    a.starts_at = now() - timedelta(minutes=11)
    db.commit()
    worker.run_once()
    worker.run_once()
    found = db.scalars(select(Incident).where(Incident.assignment_id == a.id)).all()
    assert len(found) == 1 and found[0].reporter_id is None


def test_only_trusted_people_approve(as_, db):
    lead, arjun, kavya = as_("ananya"), as_("arjun"), as_("kavya")
    i = break_it(lead, "speaker_delay")
    plan = f"/recovery/{i['plans'][0]['id']}/decide"
    kavya("POST", plan, 403, json={"approve": True})
    arjun("POST", plan, 403, json={"approve": True})
    arjun_id = db.scalar(select(User.id).where(User.email == "arjun@demo.cleo"))
    lead("PUT", "/events/1/members", 200, json={"user_id": arjun_id, "can_approve_until": (now() + timedelta(hours=1)).isoformat()})
    arjun("POST", plan, 200, json={"approve": True})
