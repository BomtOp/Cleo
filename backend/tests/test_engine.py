from datetime import datetime, timedelta, timezone

from app.engine import blueprint, staffing
from app.engine.graph import Edge, Node, blast_radius, critical_path, cycle_if_added, topological_order
from app.engine.matching import Job, Person, Slot, rank, why_not
from app.engine.schedule import Item, push, swap

T0 = datetime(2027, 1, 9, 9, tzinfo=timezone.utc)


def at(minutes):
    return T0 + timedelta(minutes=minutes)


def node(i, start, length=30, status="ready"):
    return Node(i, f"T{i}", status, at(start), at(start + length))


CHAIN = [node(1, 0), node(2, 30), node(3, 60), node(4, 200)]
EDGES = [Edge(1, 2), Edge(2, 3), Edge(3, 4)]


def test_cycle_is_found_with_its_path():
    assert cycle_if_added(EDGES, before=3, after=1) == [1, 2, 3]
    assert cycle_if_added(EDGES, before=1, after=3) is None


def test_open_ended_failure_blocks_everything_behind_it():
    hit = blast_radius(CHAIN, EDGES, {1: None})
    assert {i: x.effect for i, x in hit.items()} == {1: "blocked", 2: "blocked", 3: "blocked", 4: "blocked"}
    assert hit[4].path == [1, 2, 3, 4]


def test_gap_absorbs_a_delay():
    hit = blast_radius(CHAIN, EDGES, {1: timedelta(minutes=20)})
    assert hit[3].effect == "at_risk"
    assert hit[4].effect == "safe" and "covers" in hit[4].reason


def test_soft_dependency_warns_but_does_not_spread():
    hit = blast_radius(CHAIN, [Edge(1, 2, "soft"), Edge(2, 3)], {1: None})
    assert hit[2].effect == "at_risk"
    assert hit[3].effect == "safe"


def test_finished_task_shields_what_is_behind_it():
    nodes = [node(1, 0), node(2, 30, status="completed"), node(3, 60)]
    hit = blast_radius(nodes, [Edge(1, 2), Edge(2, 3)], {1: None})
    assert hit[2].effect == "safe" and 3 not in hit


def test_unrelated_tasks_are_left_alone():
    assert 9 not in blast_radius([*CHAIN, node(9, 0)], EDGES, {1: None})


def test_order_and_critical_path():
    assert topological_order(CHAIN, EDGES) == [1, 2, 3, 4]
    assert critical_path([*CHAIN, node(9, 0, 60)], EDGES) == [1, 2, 3, 4]


def person(i, **kw):
    return Person(i, f"P{i}", kw.pop("skills", {1}), availability=[Slot(at(0), at(600))], **kw)


JOB = Job(1, "Sound", Slot(at(60), at(120)), 1, "Sound", 5, "AV")


def test_each_hard_rule_has_its_own_reason():
    assert why_not(person(1), JOB) is None
    assert "Doesn't have" in why_not(person(1, skills=set()), JOB)
    assert "verified" in why_not(person(1, unverified={1}), JOB)
    assert "Already on" in why_not(person(1, busy=[Slot(at(90), at(100))]), JOB)
    assert "Opted out" in why_not(person(1, opted_out={"av"}), JOB)
    assert "limit" in why_not(person(1, max_hours=0.5), JOB)
    assert "shared pool" in why_not(person(1, eligible=False), JOB)
    split = Person(1, "P", {1}, availability=[Slot(at(0), at(90)), Slot(at(90), at(200))])
    assert why_not(split, JOB) is None
    split.availability = [Slot(at(0), at(90)), Slot(at(91), at(200))]
    assert "free" in why_not(split, JOB)


def test_ranking_prefers_lighter_load_and_same_team():
    people = [person(1, busy=[Slot(at(200), at(400))]), person(2), person(3, team_ids={5})]
    can, _ = rank(people, JOB)
    assert [m.person.id for m in can] == [3, 2, 1]


def test_solver_keeps_the_specialist_for_the_job_only_they_can_do():
    leaflets = Job(2, "Leaflets", Slot(at(60), at(120)))
    people = [person(1, skills={1}, interests={"av"}), person(2, skills=set())]
    for method in (staffing.solve, staffing.greedy):
        plan = method([leaflets, JOB], people)
        assert sorted(plan.picks) == [(1, 1), (2, 2)] and not plan.gaps


def test_solver_reports_gaps_and_never_double_books():
    other = Job(2, "Also sound", Slot(at(90), at(150)), 1, "Sound")
    plan = staffing.solve([JOB, other], [person(1)])
    assert len(plan.picks) == 1 and sum(plan.gaps.values()) == 1


def test_push_slides_only_as_far_as_needed():
    items = [Item(1, "A", 1, at(0), at(30)), Item(2, "B", 1, at(40), at(60)), Item(3, "C", 1, at(120), at(150)),
             Item(4, "Other room", 2, at(30), at(60))]
    assert [(m.id, m.minutes) for m in push(items, 1, 25)] == [(1, 25), (2, 15)]


def test_swap_keeps_lengths():
    moves = swap(Item(1, "A", 1, at(0), at(60)), Item(2, "B", 1, at(70), at(90)))
    assert [(m.id, m.new_start, m.new_end) for m in moves] == [(2, at(0), at(20)), (1, at(30), at(90))]


def test_blueprint_reads_numbers_and_builds_a_valid_graph():
    plan = blueprint.draft("A 6 hour hackathon for 150 students with a keynote and pizza")
    assert plan["capacity"] == 150 and plan["length_minutes"] == 360
    keys = {t["key"]: n for n, t in enumerate(plan["tasks"], 1)}
    edges = [Edge(keys[b], keys[t["key"]]) for t in plan["tasks"] for b in t["needs"]]
    nodes = [node(n, t["start"], t["length"]) for n, t in enumerate(plan["tasks"], 1)]
    assert len(topological_order(nodes, edges)) == len(nodes)
    assert blueprint.draft("something small")["assumed"]
