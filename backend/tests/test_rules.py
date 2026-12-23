"""Permissions, approvals, offline work, notifications, handover and records."""
from datetime import timedelta

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app import worker
from app.core.config import settings
from app.core.db import now
from app.models import (
    Assignment,
    AuditRecord,
    Booking,
    Event,
    Notification,
    Resource,
    StateTransition,
    SyncConflict,
    Task,
    User,
)


def iso(hours):
    return (now() + timedelta(hours=hours)).isoformat()


def uid(db, name):
    return db.scalar(select(User.id).where(User.email == f"{name}@demo.cleo"))


def tid(db, title):
    return db.scalar(select(Task.id).where(Task.title == title, Task.event_id == 1))


# ---- who can see and do what

def test_clubs_are_separate(as_):
    ishita = as_("ishita")
    ishita("POST", "/clubs/1/announcements", 403, json={"title": "Hello", "body": "Not my club"})
    ishita("GET", "/clubs/1/contacts", 403)
    assert "members" not in ishita("GET", "/clubs/1", 200)
    shared = ishita("GET", "/clubs/3/contacts", 200)
    assert shared and all(c["shared"] and c["notes"] == "" for c in shared)
    assert not any("Nimbus" in c["name"] for c in shared)


def test_partner_without_edit_rights_sees_no_money(as_):
    ishita = as_("ishita")
    ishita("GET", "/events/1/budget", 403)
    ishita("GET", "/events/1/crew", 200)
    as_("rehan")("GET", "/events/1/budget", 200)  # Media Club was given edit rights


def test_volunteers_cannot_run_the_event(as_, db):
    kavya = as_("kavya")
    for method, path, body in (("POST", "/events/1/status", {"to": "cancelled", "reason": "ha"}), ("POST", "/events/1/chaos/no_show", None),
                               ("GET", "/events/1/registrations", None), ("GET", f"/events/1/tasks/{tid(db, 'Serve lunch')}/candidates", None)):
        kavya(method, path, 403, json=body)
    board = kavya("GET", "/events/1/crew", 200)
    assert all(a["share_path"] is None for a in board["assignments"])
    assert "@demo.cleo" not in str(board)


def test_strangers_see_only_the_public_page(as_):
    out = as_()
    out("GET", "/events/1", 401)
    page = out("GET", "/public/events/campus-technology-fest-2027", 200)
    assert set(page) == {"id", "name", "summary", "status", "starts_at", "ends_at", "club", "seats_left", "registration_open", "schedule",
                         "colour", "poster", "bring", "alerts", "going", "price", "ideas_open", "rating", "club_rating", "speakers", "reviews"}
    past = out("GET", "/public/events/code-sprint-2026", 200)
    assert past["reviews"] and all(" " not in r["by"] for r in past["reviews"])  # first names only
    out("GET", "/public/events/campus-photo-walk", 404)  # still waiting for approval
    zoya = as_("zoya")
    zoya("GET", "/events/1/overview", 403)
    zoya("GET", "/events/1/plan", 403)


def test_one_persons_shift_is_not_anothers(as_, db):
    theirs = db.scalar(select(Assignment.id).where(Assignment.user_id == uid(db, "arjun"), Assignment.status == "accepted"))
    as_("kavya")("POST", f"/shifts/{theirs}/answer", 404, json={"accept": False})


def test_wrong_password_and_throttle(as_):
    c = as_()
    codes = [c("POST", "/auth/login", json={"email": "nobody@demo.cleo", "password": "x"}).status_code for _ in range(11)]
    assert codes[0] == 401 and codes[-1] == 429


# ---- people who don't use the app

def test_answer_from_a_link_without_signing_in(as_, db):
    ananya = as_("ananya")
    offer = ananya("POST", f"/events/1/tasks/{tid(db, 'Serve lunch')}/offers", 201, json={"user_id": uid(db, "pooja"), "override_reason": "She agreed by phone"})
    guest = as_()
    page = guest("GET", offer["share_path"], 200)
    assert page["name"] == "Pooja" and "email" not in str(page)
    assert guest("POST", offer["share_path"] + "/answer", 200, json={"accept": True})["status"] == "accepted"
    guest("POST", offer["share_path"] + "/answer", 200, json={"accept": True})  # a double tap is harmless
    guest("GET", "/t/not-a-real-token", 404)


def test_overriding_a_rule_needs_a_reason_and_leaves_a_trace(as_, db):
    ananya, task = as_("ananya"), tid(db, "Serve lunch")
    ananya("POST", f"/events/1/tasks/{task}/offers", 409, json={"user_id": uid(db, "pooja")})
    ananya("POST", f"/events/1/tasks/{task}/offers", 201, json={"user_id": uid(db, "pooja"), "override_reason": "She agreed by phone"})
    assert "agreed by phone" in str(ananya("GET", "/events/1/audit", 200))


def test_silence_is_escalated_and_sent_is_not_seen(as_, db):
    ananya = as_("ananya")
    ananya("POST", f"/events/1/tasks/{tid(db, 'Put up direction signs')}/offers", 201, json={"user_id": uid(db, "yash")})
    n = db.scalar(select(Notification).where(Notification.user_id == uid(db, "yash")).order_by(Notification.id.desc()))
    assert n.acked_at is None and n.read_at is None
    n.escalate_at = now() - timedelta(seconds=1)
    db.commit()
    worker.run_once()
    assert any("No answer yet from Yash" in x["title"] for x in ananya("GET", "/notifications", 200)["items"])


def test_failed_email_is_retried_then_given_up(db, monkeypatch):
    monkeypatch.setattr(settings, "smtp_host", "mail.invalid")

    def broken(*_):
        raise OSError("no route")

    monkeypatch.setattr(worker, "send_email", broken)
    db.query(Notification).update({"email_status": "skipped"})
    n = Notification(user_id=1, title="Hello")
    db.add(n)
    db.commit()
    for expected in ("queued", "queued", "queued", "queued", "failed"):
        n.next_try_at = now()
        db.commit()
        worker.deliver(db)
        db.commit()
        assert n.email_status == expected


# ---- offline

def change(db, title, to, op="op-00000001", version=None):
    t = db.scalar(select(Task).where(Task.title == title, Task.event_id == 1).execution_options(populate_existing=True))
    return {"changes": [{"op_id": op, "task_id": t.id, "to": to, "base_version": version or t.version, "made_at": now().isoformat()}]}


def test_offline_change_syncs_once(as_, db):
    tanvi = as_("tanvi")
    body = change(db, "Meet the keynote speaker", "in_progress")
    assert tanvi("POST", "/sync", 200, json=body)[0]["result"] == "applied"
    assert tanvi("POST", "/sync", 200, json=body)[0]["result"] == "already_synced"


def test_offline_conflict_goes_to_a_person(as_, db):
    tanvi, ananya = as_("tanvi"), as_("ananya")
    body = change(db, "Meet the keynote speaker", "completed")
    ananya("POST", f"/events/1/tasks/{tid(db, 'Meet the keynote speaker')}/status", 200, json={"to": "blocked", "reason": "Flight delayed"})
    assert tanvi("POST", "/sync", 200, json=body)[0]["result"] == "conflict"
    assert db.scalar(select(Task.status).where(Task.title == "Meet the keynote speaker")) == "blocked"
    c = db.scalar(select(SyncConflict.id))
    ananya("POST", f"/conflicts/{c}/settle", 200, json={"accept": False})


def test_offline_change_you_may_not_make_is_refused(as_, db):
    assert as_("joel")("POST", "/sync", 200, json=change(db, "Meet the keynote speaker", "completed"))[0]["result"] == "refused"


# ---- plan and state rules

def test_illegal_jump_and_waiting_task(as_, db):
    ananya = as_("ananya")
    ananya("POST", f"/events/1/tasks/{tid(db, 'Confirm the lunch order')}/status", 409, json={"to": "in_progress"})
    r = ananya("POST", f"/events/1/tasks/{tid(db, 'Speaker rehearsal')}/status", 409, json={"to": "in_progress"})
    assert r["code"] == "waiting_on" and "Test main stage sound" in r["message"]
    ananya("POST", f"/events/1/tasks/{tid(db, 'Speaker rehearsal')}/status", 200, json={"to": "in_progress", "reason": "Speaker is early"})


def test_two_people_edit_one_task(as_, db):
    ananya, arjun = as_("ananya"), as_("arjun")
    t = next(t for t in ananya("GET", "/events/1/plan", 200)["tasks"] if t["title"] == "Serve lunch")
    body = {k: t[k] for k in ("title", "criticality", "people_needed", "starts_at", "ends_at", "version", "team_id")}
    ananya("PUT", f"/events/1/tasks/{t['id']}", 200, json=body | {"people_needed": 4})
    assert arjun("PUT", f"/events/1/tasks/{t['id']}", 409, json=body)["code"] == "changed_meanwhile"


def test_whole_life_of_an_event(as_, db):
    rehan, menon = as_("rehan"), as_("prof.menon")
    draft = rehan("POST", "/events/blueprint", 200, json={"text": "3 hour photo talk for 120 people with a guest speaker"})
    e = rehan("POST", "/events", 201, json={"club_id": 2, "name": "Lens Talk", "starts_at": iso(48), "ends_at": iso(51),
                                            "capacity": 120, "tasks": draft["tasks"]})["id"]
    staffing = rehan("POST", f"/events/{e}/staffing/draft?save=true", 200)
    assert staffing["method"] == "cp-sat" and staffing["picks"]
    sent = rehan("POST", f"/events/{e}/staffing/send", 200)
    assert sent["sent"] == len(staffing["picks"]) and not sent["skipped"]
    rehan("POST", f"/events/{e}/status", 409, json={"to": "live"})
    rehan("POST", f"/events/{e}/status", 200, json={"to": "proposed"})
    turn = next(a for a in menon("GET", "/approvals", 200) if a["event"]["id"] == e)
    menon("POST", f"/approvals/{turn['id']}/decide", 422, json={"approve": False})
    menon("POST", f"/approvals/{turn['id']}/decide", 200, json={"approve": False, "reason": "Add a first-aid point"})
    rehan("POST", f"/events/{e}/status", 200, json={"to": "proposed"})
    turn = next(a for a in menon("GET", "/approvals", 200) if a["event"]["id"] == e)
    assert menon("POST", f"/approvals/{turn['id']}/decide", 200, json={"approve": True})["event_status"] == "approved"
    rehan("POST", f"/events/{e}/status", 200, json={"to": "live"})
    rehan("POST", f"/events/{e}/status", 200, json={"to": "wrap_up"})
    assert rehan("POST", f"/events/{e}/status", 409, json={"to": "closed"})["code"] == "loose_ends"
    for t in db.scalars(select(Task).where(Task.event_id == e).order_by(Task.starts_at)).all():
        rehan("POST", f"/events/{e}/tasks/{t.id}/status", 200, json={"to": "completed", "reason": "Done"})
    rehan("PATCH", f"/events/{e}", 200, json={"lessons": "Start sound checks earlier."})
    rehan("POST", f"/events/{e}/status", 200, json={"to": "closed"})
    book = rehan("POST", f"/events/{e}/runbook", 201)["id"]
    again = rehan("POST", "/events", 201, json={"club_id": 2, "name": "Lens Talk 2", "starts_at": iso(480), "ends_at": iso(483), "runbook_id": book})
    plan = rehan("GET", f"/events/{again['id']}/plan", 200)
    assert len(plan["tasks"]) == len(draft["tasks"]) and plan["links"]
    assert rehan("GET", "/clubs/2/search?q=sound checks", 200)


def test_big_events_need_two_approvals_and_admin_override_is_logged(as_, db):
    ananya, office = as_("ananya"), as_("office")
    e = ananya("POST", "/events", 201, json={"club_id": 1, "name": "Huge Show", "starts_at": iso(90), "ends_at": iso(94), "capacity": 900})["id"]
    ananya("POST", f"/events/{e}/status", 200, json={"to": "proposed"})
    turn = next(a for a in office("GET", "/approvals", 200) if a["event"]["id"] == e)
    office("POST", f"/approvals/{turn['id']}/decide", 422, json={"approve": True})
    assert office("POST", f"/approvals/{turn['id']}/decide", 200, json={"approve": True, "reason": "Coordinator is on leave"})["event_status"] == "proposed"
    turn = next(a for a in office("GET", "/approvals", 200) if a["event"]["id"] == e)
    assert office("POST", f"/approvals/{turn['id']}/decide", 200, json={"approve": True})["event_status"] == "approved"
    assert db.scalar(select(AuditRecord).where(AuditRecord.action == "approval_override")).reason == "Coordinator is on leave"


def test_office_takes_a_hall_back(as_, db):
    b = db.scalar(select(Booking).join(Resource).where(Resource.name == "Workshop Hall", Booking.event_id == 1))
    as_("ananya")("POST", f"/bookings/{b.id}/override", 403, json={"reason": "I want it"})
    as_("office")("POST", f"/bookings/{b.id}/override", 422, json={"reason": ""})
    as_("office")("POST", f"/bookings/{b.id}/override", 200, json={"reason": "Exam tomorrow morning"})
    assert "taken back" in str(as_("ananya")("GET", "/notifications", 200))


# ---- other workflows

def test_swap_needs_both_people_and_an_organiser(as_, db):
    sneha, sara, ananya = as_("sneha"), as_("sara"), as_("ananya")
    shift = sneha("GET", "/me/shifts", 200)[0]
    swap = sneha("POST", f"/shifts/{shift['id']}/swap", 201, json={"to_user_id": uid(db, "sara"), "reason": "Exam"})["id"]
    ananya("POST", f"/swaps/{swap}/decide", 409, json={"accept": True})
    sara("POST", f"/swaps/{swap}/answer", 200, json={"accept": True})
    ananya("POST", f"/swaps/{swap}/decide", 200, json={"accept": True})
    assert sara("GET", "/me/shifts", 200)[0]["status"] == "accepted" and sneha("GET", "/me/shifts", 200) == []


def test_recruitment_to_membership(as_, db):
    zoya, arjun = as_("zoya"), as_("arjun")
    zoya("POST", "/clubs/1/drives/1/apply", 422, json={"answers": ["Only one"]})
    zoya("POST", "/clubs/1/drives/1/apply", 201, json={"answers": ["I sing", "Mondays"]})
    assert zoya("POST", "/clubs/1/drives/1/apply", json={"answers": ["I sing", "Mondays"]}).json()["code"] == "already_applied"
    first, second = arjun("GET", "/clubs/1/drives/1/applications", 200)
    slot = iso(30)
    arjun("POST", f"/clubs/1/applications/{first['id']}/decide", 200, json={"status": "interview", "interview_at": slot})
    assert arjun("POST", f"/clubs/1/applications/{second['id']}/decide", json={"status": "interview", "interview_at": slot}).json()["code"] == "interviewer_busy"
    arjun("POST", f"/clubs/1/applications/{second['id']}/decide", 200, json={"status": "accepted"})
    assert zoya("GET", "/clubs/1", 200)["my_role"] == "member"


def test_handover_is_complete_before_power_moves(as_, db):
    ananya, farhan = as_("ananya"), as_("farhan")
    h = ananya("POST", "/clubs/1/handovers", 201, json={"incoming_president_id": uid(db, "farhan"), "label": "2027-28"})
    assert {i["kind"] for i in h["items"]} == {"role", "task", "custody", "contact", "runbook"}
    ananya("POST", f"/clubs/1/handovers/{h['id']}/complete", 409)
    ananya("POST", f"/clubs/1/handovers/{h['id']}/items/{h['items'][0]['id']}/ack", 403)
    for i in h["items"]:
        farhan("POST", f"/clubs/1/handovers/{h['id']}/items/{i['id']}/ack", 200)
    ananya("POST", f"/clubs/1/handovers/{h['id']}/complete", 200)
    assert farhan("GET", "/clubs/1", 200)["my_role"] == "president" and ananya("GET", "/clubs/1", 200)["my_role"] == "member"


def test_ticket_works_once(as_):
    zoya, priya = as_("zoya"), as_("priya")
    code = zoya("POST", "/events/1/register", 201)["code"]
    qr = zoya("GET", f"/me/tickets/{code}/qr.svg").text
    assert 'xmlns="http://www.w3.org/2000/svg"' in qr  # browsers won't show it as an image without this
    assert 'viewBox="0 0 29 29"' in qr  # a full QR with its quiet edge, not a Micro QR
    priya("POST", "/events/1/check-in", 200, json={"code": code})
    assert priya("POST", "/events/1/check-in", 409, json={"code": code})["code"] == "already_in"


def test_collaboration_grants_exactly_what_was_agreed(as_, db):
    ishita, rehan = as_("ishita"), as_("rehan")
    night = db.scalar(select(Event.id).where(Event.slug == "robot-night"))
    rehan("POST", f"/events/{night}/teams", 403, json={"name": "Media"})
    ishita("POST", "/clubs/3/collabs", 201, json={"to_club_id": 2, "kind": "cohost", "event_id": night, "message": "Film our night?"})
    ask = next(r for r in rehan("GET", "/clubs/2/collabs", 200)["requests"] if r["incoming"])
    rehan("POST", f"/clubs/2/collabs/{ask['id']}/answer?accept=true", 200)
    rehan("POST", f"/events/{night}/teams", 201, json={"name": "Media"})
    ishita("DELETE", f"/events/{night}/clubs/2", 200)
    rehan("POST", f"/events/{night}/teams", 403, json={"name": "More"})


def test_history_cannot_be_rewritten(db):
    row = db.scalar(select(StateTransition.id))
    for sql in ("update state_transitions set summary = 'x' where id = :i", "delete from state_transitions where id = :i"):
        with pytest.raises(DBAPIError, match="append-only"):
            db.execute(text(sql), {"i": row})
        db.rollback()


def test_reading_everything_works_for_every_role(as_):
    """A sweep over the read endpoints, so a broken page is caught here first."""
    pages = ["/me", "/me/profile", "/me/shifts", "/me/swaps", "/me/tickets", "/me/passport", "/skills", "/clubs", "/clubs/1", "/events",
             "/events/1", "/events/1/schedule", "/events/1/open-jobs", "/notifications", "/approvals", "/chaos/scenarios", "/auth/demo-accounts"]
    inside = [f"/events/1/{p}" for p in ("plan", "crew", "resources", "map", "overview", "incidents", "replay", "budget", "risks", "report",
                                       "audit", "conflicts", "registrations")]
    club = [f"/clubs/1/{p}" for p in ("assets", "contacts", "collabs", "insights", "handovers", "runbooks", "patterns", "search?q=projector",
                                    "drives/1/applications", "members/1/profile")]
    for who in ("ananya", "zoya", "prof.menon", "office"):
        for p in pages:
            as_(who)("GET", p, 200)
    for p in inside + club:
        as_("ananya")("GET", p, 200)
    patterns = as_("ananya")("GET", "/clubs/1/patterns", 200)
    assert patterns["teams"][0]["team"] == "AV" and patterns["based_on"] == 12
    assert as_("ananya")("GET", "/clubs/1/search?q=projectors", 200)[0]["title"].lower().startswith("projector")


def test_campus_home_is_for_everyone(as_):
    zoya, ananya, menon = as_("zoya"), as_("ananya"), as_("prof.menon")
    home = zoya("GET", "/campus", 200)
    assert len(home["clubs"]) == 8 and all(c["president"] and c["meets"] for c in home["clubs"])
    assert home["events"][0]["status"] == "live"
    assert "Campus Photo Walk" not in {e["name"] for e in home["events"]}  # not approved yet
    assert "Fest day!" not in {n["title"] for n in home["news"]}  # for members only
    assert "Fest day!" in {n["title"] for n in ananya("GET", "/campus", 200)["news"]}
    assert "Approve Campus Photo Walk" in {t["title"] for t in menon("GET", "/campus", 200)["todo"]}


def test_a_club_can_be_asked_and_describes_itself(as_):
    zoya, ananya = as_("zoya"), as_("ananya")
    club = zoya("GET", "/clubs/1", 200)
    assert "members" not in club and club["runs_it"][0]["name"] == "Ananya Rao"
    zoya("POST", "/clubs/1/ask", 201, json={"question": "Can beginners come?"})
    note = ananya("GET", "/notifications", 200)["items"][0]
    assert "Can beginners come?" in note["body"] and "zoya@demo.cleo" in note["body"]
    zoya("PATCH", "/clubs/1", 403, json={"tagline": "Mine now"})
    ananya("PATCH", "/clubs/1", 200, json={"tagline": "We build", "about": "New words", "meets": "Mondays"})
    assert zoya("GET", "/clubs/1", 200)["about"] == "New words"
