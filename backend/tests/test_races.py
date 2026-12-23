"""Real simultaneous requests, on separate threads and database connections."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from sqlalchemy import func, select

from app.core.db import SessionLocal, now
from app.core.errors import AppError
from app.models import Assignment, Booking, ClubMembership, Event, Registration, Resource, Task, TaskDependency, User
from app.services import bookings, crew
from sqlalchemy.exc import IntegrityError


def together(*jobs):
    with ThreadPoolExecutor(len(jobs)) as pool:
        return [f.result() for f in [pool.submit(j) for j in jobs]]


def iso(hours):
    return (now() + timedelta(hours=hours)).isoformat()


def test_two_clubs_one_hall_one_winner(as_, db):
    hall = db.scalar(select(Resource.id).where(Resource.name == "Seminar Hall"))
    ananya, ishita = as_("ananya"), as_("ishita")
    robot_night = db.scalar(select(Event.id).where(Event.slug == "robot-night"))
    body = {"resource_id": hall, "starts_at": iso(30), "ends_at": iso(32)}
    codes = [r.status_code for r in together(
        lambda: ananya("POST", "/events/1/bookings", json=body),
        lambda: ishita("POST", f"/events/{robot_night}/bookings", json=body))]
    assert sorted(codes) == [201, 409]
    assert db.scalar(select(func.count()).select_from(Booking).where(
        Booking.resource_id == hall, Booking.status == "confirmed")) == 1
    late = ishita("POST", f"/events/{robot_night}/bookings", 409, json=body)
    assert late["code"] == "double_booking" and late["detail"]["alternatives"]


def test_constraint_holds_even_without_the_friendly_check(db, monkeypatch):
    """Switch the Python check off: the database alone still refuses the second booking."""
    monkeypatch.setattr(bookings, "clashes", lambda *a, **k: [])
    e, hall = db.get(Event, 1), db.scalar(select(Resource).where(Resource.name == "Seminar Hall"))
    bookings.book(db, e, hall, now(), now() + timedelta(hours=1), actor_id=1)
    db.commit()
    with pytest.raises(IntegrityError, match="ex_bookings_no_overlap"):
        bookings.book(db, e, hall, now(), now() + timedelta(hours=1), actor_id=1)


def test_back_to_back_bookings_are_fine(as_, db):
    hall = db.scalar(select(Resource.id).where(Resource.name == "Seminar Hall"))
    t = [iso(40), iso(41), iso(42)]
    for a, b in ((0, 1), (1, 2)):
        as_("ananya")("POST", "/events/1/bookings", 201, json={"resource_id": hall, "starts_at": t[a], "ends_at": t[b]})


def test_two_organisers_ask_the_same_person(db):
    """Different tasks, same time, same person, same moment."""
    start = now() + timedelta(hours=20)
    tasks = [Task(event_id=1, title=f"Clash {n}", starts_at=start, ends_at=start + timedelta(hours=1)) for n in (1, 2)]
    db.add_all(tasks)
    db.commit()
    yash = db.scalar(select(User.id).where(User.email == "yash@demo.cleo"))

    def ask(task_id):
        def go():
            with SessionLocal() as s:
                try:
                    crew.offer(s, s.get(Event, 1), s.get(Task, task_id), yash, actor_id=1)
                    s.commit()
                    return "asked"
                except (AppError, IntegrityError):
                    return "refused"
        return go

    assert sorted(together(ask(tasks[0].id), ask(tasks[1].id))) == ["asked", "refused"]


def test_last_place_on_a_task(as_, db):
    task = db.scalar(select(Task.id).where(Task.title == "Put up direction signs"))
    results = together(*[lambda c=as_(n): c("POST", f"/events/1/open-jobs/{task}/take") for n in ("joel", "ritika", "divya")])
    assert sorted(r.status_code for r in results) == [201, 409, 409]


def test_last_seat_and_waitlist(as_, db):
    night = db.scalar(select(Event.id).where(Event.slug == "robot-night"))
    path = f"/events/{night}/register"
    nikhil = as_("nikhil")
    nikhil("DELETE", path, 200)
    got = together(*[lambda c=as_(n): c("POST", path).json()["status"] for n in ("zoya", "joel", "divya")])
    assert sorted(got) == ["confirmed", "waitlisted", "waitlisted"]
    assert nikhil("POST", path, 201)["status"] == "waitlisted"  # no jumping the queue
    first = db.scalar(select(Registration).where(Registration.event_id == night, Registration.status == "waitlisted")
                      .order_by(Registration.created_at))
    as_("sara")("DELETE", path, 200)
    db.refresh(first)
    assert first.status == "confirmed"
    assert db.scalar(select(func.count()).select_from(Registration).where(
        Registration.event_id == night, Registration.status == "confirmed")) == 3


def test_half_a_loop_each(as_, db):
    ids = {t.title: t.id for t in db.scalars(select(Task).where(Task.event_id == 1))}
    a, b = ids["Serve lunch"], ids["Film the keynote"]
    ananya, arjun = as_("ananya"), as_("arjun")
    codes = [r.status_code for r in together(
        lambda: ananya("POST", "/events/1/links", json={"before": a, "after": b}),
        lambda: arjun("POST", "/events/1/links", json={"before": b, "after": a}))]
    assert sorted(codes) == [201, 409]


def test_loop_is_refused_and_explained(as_, db):
    ids = {t.title: t.id for t in db.scalars(select(Task).where(Task.event_id == 1))}
    r = as_("ananya")("POST", "/events/1/links", 409, json={"before": ids["Main stage ready"], "after": ids["Test main stage sound"]})
    assert r["code"] == "cycle" and "Speaker rehearsal" in r["message"]


def test_retry_with_the_same_key_happens_once(as_, db):
    ananya = as_("ananya")
    hall = db.scalar(select(Resource.id).where(Resource.name == "Seminar Hall"))
    send = lambda: ananya("POST", "/events/1/bookings", headers={"Idempotency-Key": "abc-123"},  # noqa: E731
                          json={"resource_id": hall, "starts_at": iso(50), "ends_at": iso(51)})
    results = together(send, send, send)
    assert {r.status_code for r in results} == {201} and len({r.json()["id"] for r in results}) == 1


def test_approve_twice_applies_once(as_):
    ananya = as_("ananya")
    i = ananya("POST", "/events/1/chaos/gate_overflow", 201)["id"]
    plan = ananya("GET", f"/incidents/{i}", 200)["plans"][0]["id"]
    send = lambda: ananya("POST", f"/recovery/{plan}/decide", json={"approve": True}).status_code  # noqa: E731
    assert sorted(together(send, send)) == [200, 409]


def test_two_presidents_cannot_both_quit(as_, db):
    farhan = db.scalar(select(ClubMembership).join(User).where(User.email == "farhan@demo.cleo"))
    ananya, second = as_("ananya"), as_("farhan")
    ananya("PATCH", f"/clubs/1/members/{farhan.id}", 200, json={"role": "president"})
    me = db.scalar(select(ClubMembership.id).join(User).where(User.email == "ananya@demo.cleo"))
    codes = [r.status_code for r in together(
        lambda: ananya("PATCH", f"/clubs/1/members/{me}", json={"leave": True}),
        lambda: second("PATCH", f"/clubs/1/members/{farhan.id}", json={"leave": True}))]
    assert sorted(codes) == [200, 409]


def test_dependency_rows_match(db):
    assert db.scalar(select(func.count()).select_from(TaskDependency)) > 10
    assert db.scalar(select(func.count()).select_from(Assignment).where(Assignment.status == "accepted")) > 10
