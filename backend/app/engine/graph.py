"""The dependency graph. Pure functions: no database, no clock, easy to test and explain."""
from collections import defaultdict, deque
from dataclasses import dataclass
from datetime import datetime, timedelta

DONE = ("completed", "waived", "cancelled")


@dataclass(frozen=True)
class Node:
    id: int
    title: str
    status: str
    starts_at: datetime
    ends_at: datetime
    criticality: str = "normal"


@dataclass(frozen=True)
class Edge:
    """`after` waits for `before`."""

    before: int
    after: int
    kind: str = "hard"


@dataclass
class Impact:
    task_id: int
    effect: str  # blocked | at_risk | safe
    path: list[int]
    reason: str
    delay: timedelta | None = None


def find_path(edges: list[Edge], start: int, goal: int) -> list[int] | None:
    """Breadth-first search along dependency edges."""
    after = defaultdict(list)
    for e in edges:
        after[e.before].append(e.after)
    came_from: dict[int, int | None] = {start: None}
    queue = deque([start])
    while queue:
        node = queue.popleft()
        if node == goal:
            path = [node]
            while (prev := came_from[path[-1]]) is not None:
                path.append(prev)
            return path[::-1]
        for nxt in after[node]:
            if nxt not in came_from:
                came_from[nxt] = node
                queue.append(nxt)
    return None


def cycle_if_added(edges: list[Edge], before: int, after: int) -> list[int] | None:
    """Adding before -> after makes a loop exactly when `after` already leads back to `before`."""
    return find_path(edges, after, before)


def topological_order(nodes: list[Node], edges: list[Edge]) -> list[int]:
    """Kahn's algorithm. Ties go to the earlier start, so the order is stable."""
    start = {n.id: (n.starts_at, n.id) for n in nodes}
    waiting = {n.id: 0 for n in nodes}
    after = defaultdict(list)
    for e in edges:
        waiting[e.after] += 1
        after[e.before].append(e.after)
    ready = sorted((i for i, count in waiting.items() if count == 0), key=start.get)
    order = []
    while ready:
        node = ready.pop(0)
        order.append(node)
        for nxt in after[node]:
            waiting[nxt] -= 1
            if waiting[nxt] == 0:
                ready.append(nxt)
        ready.sort(key=start.get)
    return order


def _minutes(delta: timedelta) -> int:
    return round(delta.total_seconds() / 60)


def blast_radius(
    nodes: list[Node], edges: list[Edge], failures: dict[int, timedelta | None]
) -> dict[int, Impact]:
    """What a failure does downstream.

    `failures` maps a task to how late it will be, or None if we don't know when it will be done.
    Walking in dependency order means every task's prerequisites are settled before the task is judged.

    - done tasks are safe, and shield whatever is behind them
    - hard dependency on something open-ended: blocked
    - hard dependency on something late: at risk, unless the gap between the two absorbs the delay
    - soft dependency on a problem: at risk, and it stops there
    """
    by_id = {n.id: n for n in nodes}
    before = defaultdict(list)
    for e in edges:
        before[e.after].append(e)
    impacts: dict[int, Impact] = {}

    for node_id in topological_order(nodes, edges):
        node = by_id[node_id]
        if node_id in failures and node.status not in DONE:
            delay = failures[node_id]
            impacts[node_id] = Impact(
                node_id, "blocked" if delay is None else "at_risk", [node_id],
                "This is where it went wrong." if delay is None else f"Running {_minutes(delay)} min late.", delay,
            )
            continue

        worst: Impact | None = None
        for edge in before[node_id]:
            cause = impacts.get(edge.before)
            if cause is None or cause.effect == "safe":
                continue
            source = by_id[edge.before]
            path = [*cause.path, node_id]
            if node.status in DONE:
                found = Impact(node_id, "safe", path, "Already done, so nothing changes.")
            elif edge.kind == "soft":
                # Marked with a zero delay so that tasks behind it aren't dragged in.
                found = Impact(node_id, "at_risk", path, f"Would rather have “{source.title}” done, but can go ahead.",
                               timedelta(0))
            elif cause.effect == "blocked":
                found = Impact(node_id, "blocked", path, f"Can't start until “{source.title}” is done.")
            else:
                gap = max(node.starts_at - source.ends_at, timedelta(0))
                left = (cause.delay or timedelta(0)) - gap
                if left <= timedelta(0):
                    found = Impact(node_id, "safe", path,
                                   f"The {_minutes(gap)} min gap after “{source.title}” covers it.")
                else:
                    found = Impact(node_id, "at_risk", path,
                                   f"Waits on “{source.title}”, so it starts about {_minutes(left)} min late.", left)
            if worst is None or _severity(found) > _severity(worst):
                worst = found
        if worst:
            impacts[node_id] = worst
    return impacts


def _severity(impact: Impact) -> tuple[int, timedelta]:
    return {"safe": 0, "at_risk": 1, "blocked": 2}[impact.effect], impact.delay or timedelta(0)


def unmet(node_id: int, nodes: dict[int, Node], edges: list[Edge]) -> list[Node]:
    """Hard prerequisites that aren't finished."""
    return [nodes[e.before] for e in edges
            if e.after == node_id and e.kind == "hard" and nodes[e.before].status not in DONE]


def critical_path(nodes: list[Node], edges: list[Edge]) -> list[int]:
    """The longest chain of hard dependencies by working time: slip any of these and the end slips."""
    by_id = {n.id: n for n in nodes}
    best: dict[int, tuple[timedelta, list[int]]] = {}
    before = defaultdict(list)
    for e in edges:
        if e.kind == "hard":
            before[e.after].append(e.before)
    for node_id in topological_order(nodes, edges):
        length, path = max((best[b] for b in before[node_id]), key=lambda x: x[0], default=(timedelta(0), []))
        node = by_id[node_id]
        best[node_id] = (length + (node.ends_at - node.starts_at), [*path, node_id])
    return max(best.values(), key=lambda x: x[0], default=(timedelta(0), []))[1]
