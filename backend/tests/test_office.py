"""Letters, the committee, the calendar and the final report."""
import base64
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app import worker
from app.models import Event, EventMember, EventTeam, Notification, Paper, Task, User

FEST = 3
PDF = base64.b64encode(b"%PDF-1.4\n%fake but starts right\n").decode()


def ident(db, model, **k):
    return db.scalar(select(model).filter_by(**k)).id


def ids(db):
    return ident(db, Event, slug="campus-technology-fest-2027"), ident(db, Event, slug="robot-night")


def test_letter_goes_all_the_way_round(as_, db):
    _, robots = ids(db)
    lead, prof, guest = as_("ishita"), as_("prof.menon"), as_("zoya")
    text = lead("GET", f"/events/{robots}/papers/draft?kind=noc&authority=director", 200)
    assert "No Objection Certificate" in text["body"] and "Robot Night" in text["title"]
    prof_id = ident(db, User, email="prof.menon@demo.cleo")
    p = lead("POST", f"/events/{robots}/papers", 201, json=text | {"decider_id": prof_id})["id"]
    assert prof("GET", f"/papers/{p}", 200)["status"] == "draft"  # faculty look over everything
    assert guest("GET", f"/papers/{p}").status_code == 404
    lead("POST", f"/papers/{p}/send", 200)
    assert lead("POST", f"/papers/{p}/send").status_code == 409  # a second press changes nothing
    assert lead("PUT", f"/papers/{p}", json=text).status_code == 409  # sent words are fixed
    assert lead("POST", f"/papers/{p}/decide", json={"to": "approved"}).status_code == 403  # not theirs to answer
    assert prof("POST", f"/papers/{p}/decide", json={"to": "revision"}).status_code == 422  # say why
    prof("POST", f"/papers/{p}/decide", 200, json={"to": "revision", "remarks": "Add the safety plan"})
    lead("PUT", f"/papers/{p}", 200, json=text | {"body": text["body"] + "\n\nSafety plan attached.", "decider_id": prof_id})
    lead("POST", f"/papers/{p}/send", 200)
    prof("POST", f"/papers/{p}/decide", 200, json={"to": "approved"})
    out = lead("GET", f"/papers/{p}", 200)
    assert out["status"] == "approved" and out["version"] == 2 and [s["status"] for s in out["steps"]] == ["draft", "submitted", "revision", "submitted", "approved"]
    assert "Safety plan" not in out["steps"][1]["body"]  # the first version is kept as it was


def test_files_are_checked_and_private(as_, db):
    _, robots = ids(db)
    lead = as_("ishita")
    p = ident(db, Paper, event_id=robots, authority="security")
    assert lead("POST", f"/papers/{p}/files", json={"data": base64.b64encode(b"<script>").decode(), "name": "a.pdf"}).status_code == 422
    f = lead("POST", f"/papers/{p}/files", 201, json={"data": PDF, "name": "../../signed copy.exe", "kind": "signed"})["id"]
    assert lead("GET", f"/papers/{p}", 200)["files"][0]["name"] == "signed copy.pdf"
    for who in ("zoya", "rahul"):
        assert as_(who)("POST", f"/files/document/{f}").status_code in (403, 404)
    path = lead("POST", f"/files/document/{f}", 200)["path"]
    r = as_()("GET", path)
    assert r.status_code == 200 and r.headers["content-disposition"].startswith("attachment") and r.content.startswith(b"%PDF")
    head, sign, name = path.rsplit("/", 1)[0].rpartition(".")
    assert as_()("GET", f"{head}.{'0' * 40}/x.pdf").status_code == 404
    letter = as_()("GET", lead("POST", f"/files/letter/{p}", 200)["path"])
    assert letter.content.startswith(b"%PDF") and len(letter.content) > 5000


def test_suggested_letters_are_written_once(as_, db):
    fest, robots = ids(db)
    lead = as_("ishita")
    want = lead("GET", f"/events/{robots}/papers", 200)["suggested"]
    made = lead("POST", f"/events/{robots}/papers/suggested", 201)["made"]
    assert made == len(want) and lead("POST", f"/events/{robots}/papers/suggested", 201)["made"] == 0
    assert as_("kavya")("POST", f"/events/{fest}/papers/suggested").status_code == 403


def test_waiting_letters_are_chased_once_a_day(as_, db):
    p = db.scalar(select(Paper).where(Paper.status == "submitted"))
    p.needed_by = datetime.now(timezone.utc) + timedelta(days=1)
    db.commit()
    from app.api.papers import chase
    assert chase(db) >= 1
    db.commit()
    assert db.scalar(select(Notification).where(Notification.user_id == p.decider_id, Notification.link == f"/papers/{p.id}"))
    assert chase(db) == 0
    worker.run_once()


def test_committee_gives_and_takes_access(as_, db):
    fest, _ = ids(db)
    lead, arjun, sneha = as_("ananya"), as_("arjun"), as_("sneha")
    s = ident(db, User, email="sneha@demo.cleo")
    assert arjun("POST", f"/events/{fest}/committee", json={"level": "secretary", "user_id": s}).status_code == 403  # access is the lead's to give
    p = lead("POST", f"/events/{fest}/committee", 201, json={"level": "secretary", "user_id": s})["id"]
    assert sneha("GET", f"/events/{fest}/desk", 200)["tasks"]["all"] > 5
    assert lead("POST", f"/events/{fest}/committee", json={"level": "secretary", "user_id": s}).status_code == 409
    lead("DELETE", f"/committee/{p}", 200)
    assert sneha("GET", f"/events/{fest}/desk").status_code == 403
    assert db.get(EventMember, (fest, ident(db, User, email="ananya@demo.cleo"))).role == "lead"


def test_department_heads_run_only_their_own(as_, db):
    fest, _ = ids(db)
    tanvi = as_("tanvi")
    team = {t.name: t.id for t in db.scalars(select(EventTeam).where(EventTeam.event_id == fest))}
    d = tanvi("GET", f"/events/{fest}/departments/{team['Hospitality']}", 200)
    assert d["can_manage"] and any(p["phone"] for p in d["people"])
    other = tanvi("GET", f"/events/{fest}/departments/{team['Arena']}", 200)
    assert not other["can_manage"] and not any(p["phone"] for p in other["people"])
    joel = ident(db, User, email="joel@demo.cleo")
    p = tanvi("POST", f"/events/{fest}/committee", 201, json={"level": "volunteer", "user_id": joel, "team_id": team["Hospitality"]})["id"]
    assert tanvi("POST", f"/events/{fest}/committee", json={"level": "volunteer", "user_id": joel, "team_id": team["Arena"]}).status_code == 403
    assert tanvi("POST", f"/events/{fest}/committee", json={"level": "joint_head", "user_id": joel, "team_id": team["Hospitality"]}).status_code == 403
    tanvi("DELETE", f"/committee/{p}", 200)
    t0 = datetime.now(timezone.utc)
    job = {"title": "Fill the water jugs", "starts_at": t0.isoformat(), "ends_at": (t0 + timedelta(hours=1)).isoformat()}
    made = tanvi("POST", f"/events/{fest}/tasks", 201, json=job | {"team_id": team["Hospitality"]})
    assert tanvi("POST", f"/events/{fest}/tasks", json=job | {"team_id": team["Arena"]}).status_code == 403
    assert tanvi("POST", f"/events/{fest}/tasks", json=job).status_code == 403
    tanvi("POST", f"/events/{fest}/tasks/{made['id']}/status", 200, json={"to": "completed"})


def test_nobody_reports_to_themselves(as_, db):
    fest, _ = ids(db)
    lead = as_("ananya")
    posts = {p["name"].split()[0]: p for p in lead("GET", f"/events/{fest}/committee", 200)["posts"] if p["level"] != "co_head"}
    assert posts["Rahul"]["reports_to"] == posts["Priya"]["id"] and posts["Priya"]["reports_to"] == posts["Ananya"]["id"]
    same = lambda n, to: {"level": posts[n]["level"], "user_id": posts[n]["user_id"], "team_id": posts[n]["team_id"], "reports_to_id": to}
    lead("PUT", f"/committee/{posts['Priya']['id']}", 200, json=same("Priya", posts["Rahul"]["id"]))
    assert lead("PUT", f"/committee/{posts['Rahul']['id']}", json=same("Rahul", posts["Priya"]["id"])).status_code == 422
    chart = {p["id"]: p["reports_to"] for p in lead("GET", f"/events/{fest}/committee", 200)["posts"]}
    for start in chart:
        seen, at = set(), start
        while at:
            assert at not in seen
            seen.add(at)
            at = chart[at]


def test_phone_numbers_stay_with_the_people_who_need_them(as_, db):
    kavya = ident(db, User, email="kavya@demo.cleo")
    assert as_("zoya")("GET", f"/people/{kavya}", 200)["contact"] is None
    assert as_("ananya")("GET", f"/people/{kavya}", 200)["contact"]["phone"]
    me = as_("kavya")
    me("PUT", "/me/details", 200, json={"phone": "+91 90000 11111", "department": "Physics"})
    assert me("PUT", "/me/details", json={"phone": "call me"}).status_code == 422
    assert as_("zoya")("GET", f"/people/{kavya}", 200)["department"] == "Physics"


def span(days=40):
    t = datetime.now(timezone.utc)
    return {"start": (t - timedelta(days=2)).isoformat(), "end": (t + timedelta(days=days)).isoformat()}


def test_calendar_shows_only_what_you_may_see(as_, db):
    fest, robots = ids(db)
    titles = lambda who, **k: {i["title"] for i in as_(who)("GET", "/calendar", 200, params=span() | k)}
    assert "Mid-semester exams" in titles("zoya") and "Robot Night committee" not in titles("zoya")
    assert "Robot Night committee" in titles("ishita")
    assert any(t.startswith("Needed:") for t in titles("ishita", event_id=robots)) and not any(t.startswith("Needed:") for t in titles("zoya", event_id=robots))
    assert "Test main stage sound" in titles("arjun", mine=True) and "Test main stage sound" not in titles("tanvi", mine=True)
    link = as_("arjun")("POST", "/me/calendar-link", 200)["path"]
    assert "Test main stage sound" in as_()("GET", link).text
    as_("arjun")("POST", "/me/calendar-link?fresh=true", 200)
    assert as_()("GET", link).status_code == 404  # the old address stops working


def test_clashes_are_found_with_a_way_out(as_, db):
    fest, robots = ids(db)
    lead = as_("ananya")
    show = db.scalar(select(Task).where(Task.event_id == fest, Task.title == "Meet the keynote speaker"))
    body = {"kind": "meeting", "title": "Quick huddle", "event_id": fest, "starts_at": show.starts_at.isoformat(), "ends_at": show.ends_at.isoformat()}
    assert as_("kavya")("POST", "/calendar", json=body).status_code == 403
    assert lead("POST", "/calendar", json={**body, "event_id": None, "kind": "holiday"}).status_code == 403
    c = lead("POST", "/calendar", 201, json=body)["id"]
    hit = [x for x in lead("GET", f"/calendar/clashes?event_id={fest}", 200) if "Quick huddle" in x["title"]]
    assert hit and "are on a shift then" in hit[0]["detail"] and hit[0]["ideas"]
    lead("DELETE", f"/calendar/{c}", 200)
    e = db.get(Event, robots)
    office = as_("office")
    office("POST", "/calendar", 201, json={"kind": "holiday", "title": "Surprise holiday", "starts_at": (e.starts_at - timedelta(hours=1)).isoformat(), "ends_at": (e.ends_at + timedelta(hours=1)).isoformat()})
    hit = [x for x in as_("ishita")("GET", f"/calendar/clashes?event_id={robots}", 200) if x["kind"] == "date"]
    assert "Surprise holiday" in hit[0]["title"] and "is clear" in hit[0]["ideas"][0]


def test_report_is_filled_in_checked_and_kept(as_, db):
    fest, _ = ids(db)
    lead, prof = as_("ananya"), as_("prof.menon")
    r = lead("GET", f"/events/{fest}/final-report", 200)
    assert r["data"]["people"]["came"] == 3 and r["data"]["papers"] and r["data"]["committee"]
    assert as_("kavya")("GET", f"/events/{fest}/final-report").status_code == 403
    lead("PUT", f"/events/{fest}/final-report", 200, json={"template": "full", "words": {"winners": "Team <Robo> & friends"}})
    assert lead("POST", f"/events/{fest}/final-report/status", json={"to": "submitted"}).status_code == 409  # still going
    lead("POST", f"/events/{fest}/status", 200, json={"to": "wrap_up"})
    lead("POST", f"/events/{fest}/final-report/status", 200, json={"to": "submitted"})
    assert lead("PUT", f"/events/{fest}/final-report", json={"words": {}}).status_code == 409
    assert lead("POST", f"/events/{fest}/final-report/status", json={"to": "approved"}).status_code == 403
    prof("POST", f"/events/{fest}/final-report/status", 200, json={"to": "draft", "remarks": "Add the winners' names"})
    lead("POST", f"/events/{fest}/final-report/status", 200, json={"to": "submitted"})
    prof("POST", f"/events/{fest}/final-report/status", 200, json={"to": "approved"})
    r = lead("GET", f"/events/{fest}/final-report", 200)
    assert r["status"] == "approved" and [v["version"] for v in r["versions"]] == [2, 1]
    for kind, item in (("report", fest), ("report-version", r["versions"][1]["id"])):
        assert as_()("GET", lead("POST", f"/files/{kind}/{item}", 200)["path"]).content.startswith(b"%PDF")


def test_editions_are_compared(as_, db):
    now = ident(db, Event, slug="code-sprint-2026")
    r = as_("ananya")("GET", f"/events/{now}/final-report", 200)
    assert r["previous"]["name"] == "Code Sprint 2025" and {c["name"] for c in r["compare"]} >= {"Came", "Problems"} and r["autopsy"]
