"""Picking people for tasks.

Hard rules decide who *can* do it. Soft preferences only order the people who can.
Every point comes with a sentence, so an organiser sees why someone is first. There is no trust score.
"""
from dataclasses import dataclass, field
from datetime import datetime, timedelta


@dataclass(frozen=True)
class Slot:
    starts_at: datetime
    ends_at: datetime

    def overlaps(self, other: "Slot") -> bool:
        return self.starts_at < other.ends_at and other.starts_at < self.ends_at

    def covers(self, other: "Slot") -> bool:
        return self.starts_at <= other.starts_at and self.ends_at >= other.ends_at

    @property
    def hours(self) -> float:
        return (self.ends_at - self.starts_at).total_seconds() / 3600


@dataclass
class Person:
    id: int
    name: str
    skills: set[int]
    unverified: set[int] = field(default_factory=set)
    availability: list[Slot] = field(default_factory=list)
    busy: list[Slot] = field(default_factory=list)
    max_hours: float = 8
    interests: set[str] = field(default_factory=set)
    opted_out: set[str] = field(default_factory=set)
    team_ids: set[int] = field(default_factory=set)
    times_done: int = 0  # finished tasks needing this skill
    eligible: bool = True


@dataclass(frozen=True)
class Job:
    id: int
    title: str
    slot: Slot
    skill_id: int | None = None
    skill_name: str = ""
    team_id: int | None = None
    team_name: str = ""
    people_needed: int = 1
    criticality: str = "normal"


@dataclass
class Match:
    person: Person
    score: int
    reasons: list[str]


def merged(slots: list[Slot]) -> list[Slot]:
    """Joins back-to-back availability, so 2-4 plus 4-6 covers 3-5."""
    out: list[Slot] = []
    for s in sorted(slots, key=lambda s: s.starts_at):
        if out and s.starts_at <= out[-1].ends_at:
            out[-1] = Slot(out[-1].starts_at, max(out[-1].ends_at, s.ends_at))
        else:
            out.append(s)
    return out


def why_not(person: Person, job: Job) -> str | None:
    """The first hard rule this person breaks, or None if they can do it."""
    if not person.eligible:
        return "Isn't in a club on this event, and hasn't joined the shared pool"
    if job.skill_id and job.skill_id in person.unverified:
        return f"{job.skill_name} hasn't been verified yet"
    if job.skill_id and job.skill_id not in person.skills:
        return f"Doesn't have {job.skill_name}"
    if job.team_name.lower() in person.opted_out:
        return f"Opted out of {job.team_name} work"
    if not any(a.covers(job.slot) for a in merged(person.availability)):
        return "Isn't free for the whole time"
    if any(b.overlaps(job.slot) for b in person.busy):
        return "Already on something else then"
    if sum(b.hours for b in person.busy) + job.slot.hours > person.max_hours:
        return f"Would go over their {person.max_hours:g} hour limit"
    return None


def preference(person: Person, job: Job) -> Match:
    hours = sum(b.hours for b in person.busy)
    score = max(0, 40 - round(hours * 8))
    reasons = ["Has nothing else on" if hours == 0 else f"Has {hours:.1f} h of other work"]
    if job.team_id and job.team_id in person.team_ids:
        score += 25
        reasons.append(f"Already works with the {job.team_name} team")
    if person.times_done:
        score += min(20, person.times_done * 7)
        reasons.append(f"Has done this kind of task {person.times_done} time{'s' if person.times_done > 1 else ''}")
    if job.team_name and job.team_name.lower() in person.interests:
        score += 15
        reasons.append(f"Said they like {job.team_name} work")
    near = timedelta(minutes=15)
    if any(abs(b.ends_at - job.slot.starts_at) < near or abs(b.starts_at - job.slot.ends_at) < near
           for b in person.busy):
        score -= 10
        reasons.append("Back to back with another task, so no break")
    return Match(person, score, reasons)


def rank(people: list[Person], job: Job) -> tuple[list[Match], list[tuple[Person, str]]]:
    can, cannot = [], []
    for person in people:
        problem = why_not(person, job)
        if problem:
            cannot.append((person, problem))
        else:
            can.append(preference(person, job))
    can.sort(key=lambda m: (-m.score, m.person.name))
    return can, cannot
