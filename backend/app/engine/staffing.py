"""Fill many tasks at once.

One-by-one picking can use up the only sound engineer on a leaflet run. CP-SAT looks at all the
tasks together. If the solver is missing or runs out of time, a greedy pass gives a usable answer.
"""
from dataclasses import dataclass

from .matching import Job, Person, preference, why_not

WEIGHT = {"critical": 1000, "high": 600, "normal": 300, "low": 150}


@dataclass
class StaffingPlan:
    picks: list[tuple[int, int]]  # (job id, person id)
    gaps: dict[int, int]  # job id -> people still missing
    method: str


def _gaps(jobs: list[Job], picks: list[tuple[int, int]]) -> dict[int, int]:
    filled = {job.id: 0 for job in jobs}
    for job_id, _ in picks:
        filled[job_id] += 1
    return {j.id: j.people_needed - filled[j.id] for j in jobs if filled[j.id] < j.people_needed}


def solve(jobs: list[Job], people: list[Person], seconds: float = 3) -> StaffingPlan:
    try:
        from ortools.sat.python import cp_model
    except ImportError:
        return greedy(jobs, people)

    model = cp_model.CpModel()
    x = {}  # x[job, person] is 1 if that person does that job
    value = []
    for job in jobs:
        for person in people:
            if why_not(person, job) is None:
                var = x[job.id, person.id] = model.new_bool_var(f"{job.id}_{person.id}")
                # Filling a seat is worth far more than any preference, and more on critical tasks.
                value.append(var * (WEIGHT[job.criticality] + preference(person, job).score))
        model.add(sum(x[job.id, p.id] for p in people if (job.id, p.id) in x) <= job.people_needed)

    loads = []
    for person in people:
        mine = [j for j in jobs if (j.id, person.id) in x]
        for i, a in enumerate(mine):
            for b in mine[i + 1:]:
                if a.slot.overlaps(b.slot):
                    model.add(x[a.id, person.id] + x[b.id, person.id] <= 1)
        minutes = sum(round(j.slot.hours * 60) * x[j.id, person.id] for j in mine)
        used = round(sum(s.hours for s in person.busy) * 60)
        if mine:
            model.add(minutes + used <= round(person.max_hours * 60))
            loads.append((minutes, used))
    # Fairness: push down the busiest person's total.
    busiest = model.new_int_var(0, 100_000, "busiest")
    for minutes, used in loads:
        model.add(busiest >= minutes + used)
    model.maximize(sum(value) - busiest)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = seconds
    solver.parameters.num_workers = 1  # same input, same answer
    solver.parameters.random_seed = 1
    if solver.solve(model) not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return greedy(jobs, people)
    picks = [key for key, var in x.items() if solver.value(var)]
    return StaffingPlan(picks, _gaps(jobs, picks), "cp-sat")


def greedy(jobs: list[Job], people: list[Person]) -> StaffingPlan:
    """Most critical first, then the task with the fewest people who could do it."""
    busy = {p.id: list(p.busy) for p in people}
    picks = []

    def options(job: Job) -> list[Person]:
        now = [Person(**{**p.__dict__, "busy": busy[p.id]}) for p in people]
        return [p for p in now if why_not(p, job) is None]

    for job in sorted(jobs, key=lambda j: (-WEIGHT[j.criticality], len(options(j)))):
        best = sorted(options(job), key=lambda p: -preference(p, job).score)[: job.people_needed]
        for person in best:
            busy[person.id].append(job.slot)
            picks.append((job.id, person.id))
    return StaffingPlan(picks, _gaps(jobs, picks), "greedy")
