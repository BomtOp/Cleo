"""Turns "a 6 hour hackathon for 150 people with a keynote" into a draft plan.

This is a set of rules, not a language model: it looks for words it knows and says which ones it
found. The draft is only a suggestion; nothing is saved until an organiser edits and accepts it.
"""
import re
from dataclasses import asdict, dataclass, field


@dataclass
class DraftTask:
    key: str
    title: str
    team: str
    start: int  # minutes from the event's start; negative is before
    length: int
    skill: str = ""
    people: int = 1
    criticality: str = "normal"
    kind: str = "task"
    needs: list[str] = field(default_factory=list)  # hard
    prefers: list[str] = field(default_factory=list)  # soft


BLOCKS = {
    "sound": (r"sound|audio|mic|music|band|concert|keynote|talk|speaker|stage|panel|performance|dance", [
        DraftTask("av_setup", "Set up sound and screen", "AV", -180, 60, "Sound", 2, "high"),
        DraftTask("av_test", "Test sound and screen", "AV", -110, 30, "Sound", 1, "critical", needs=["av_setup"]),
    ]),
    "speaker": (r"keynote|talk|speaker|guest|panel|lecture", [
        DraftTask("speaker_in", "Meet and settle the speaker", "Hospitality", -60, 45, "Hosting", 1, "high"),
        DraftTask("rehearse", "Speaker rehearsal", "Stage", -45, 30, "Stage", 1, "high",
                  needs=["av_test"], prefers=["speaker_in"]),
    ]),
    "contest": (r"hackathon|contest|competition|coding|quiz|robo\w*|match|tournament", [
        DraftTask("rules", "Publish rules and judging sheet", "Contest", -1440, 60, "", 1, "high"),
        DraftTask("judges", "Brief the judges", "Contest", -60, 30, "Hosting", 1, "high", needs=["rules"]),
        DraftTask("contest_run", "Run the contest floor", "Contest", 30, 120, "", 2, "high", needs=["judges"]),
    ]),
    "food": (r"food|lunch|dinner|snack|tea|coffee|pizza", [
        DraftTask("food_order", "Confirm the food order", "Hospitality", -1440, 30, "", 1, "high"),
        DraftTask("food_serve", "Serve food", "Hospitality", 120, 60, "", 3, "normal", needs=["food_order"]),
    ]),
    "media": (r"photo|video|media|stream|record|social", [
        DraftTask("camera", "Set up cameras", "Media", -90, 45, "Camera", 1, "normal"),
        DraftTask("shoot", "Cover the event", "Media", 0, 120, "Camera", 1, "normal", needs=["camera"]),
    ]),
}


def draft(text: str) -> dict:
    lower = text.lower()
    people = re.search(r"(\d[\d,]*)\s*(?:people|students|participants|attendees|guests|seats)", lower)
    hours = re.search(r"(\d+(?:\.\d+)?)\s*-?\s*(?:hours?|hrs?|h)\b", lower)
    crowd = int(people.group(1).replace(",", "")) if people else 100
    length = round(float(hours.group(1)) * 60) if hours else 180
    found, tasks = [], [
        DraftTask("venue_open", "Open and check the venue", "Logistics", -240, 45, "", 2, "high"),
        DraftTask("desk", "Set up the registration desk", "Registration", -90, 45, "", 1, "high", needs=["venue_open"]),
        DraftTask("gate", "Run the registration desk", "Registration", -45, 105, "",
                  max(2, -(-crowd // 75)), "high", needs=["desk"]),
    ]
    ready = ["desk"]
    for name, (pattern, block) in BLOCKS.items():
        match = re.search(rf"\b(?:{pattern})", lower)
        if match:
            found.append(f"“{match.group(0)}” added {name} tasks")
            tasks += [DraftTask(**{**asdict(t), "needs": list(t.needs) or (["venue_open"] if t.start > -400 else [])})
                      for t in block]
            ready += {"sound": ["av_test"], "speaker": ["rehearse"], "contest": ["judges"]}.get(name, [])
    tasks.append(DraftTask("doors", "Doors open", "Stage", -15, 15, "", 0, "critical", "milestone", needs=ready))
    tasks.append(DraftTask("pack", "Pack up and hand back the venue", "Logistics", length, 60, "", 3, "normal"))
    assumed = []
    if not people:
        assumed.append("No crowd size found, so I assumed 100 people")
    if not hours:
        assumed.append("No length found, so I assumed 3 hours")
    return {
        "capacity": crowd, "length_minutes": length, "found": found, "assumed": assumed,
        "tasks": [asdict(t) for t in sorted(tasks, key=lambda t: t.start)],
    }
