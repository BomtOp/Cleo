"""Run-of-show arithmetic: push one item and see what else has to move."""
from dataclasses import dataclass
from datetime import datetime, timedelta


@dataclass(frozen=True)
class Item:
    id: int
    title: str
    venue_id: int | None
    starts_at: datetime
    ends_at: datetime
    movable: bool = True  # finished and live items stay put


@dataclass(frozen=True)
class Move:
    id: int
    title: str
    old_start: datetime
    new_start: datetime
    new_end: datetime

    @property
    def minutes(self) -> int:
        return round((self.new_start - self.old_start).total_seconds() / 60)


def push(items: list[Item], item_id: int, minutes: int) -> list[Move]:
    """Later items in the same venue slide only as far as they must, so breaks soak up a delay."""
    first = next(i for i in items if i.id == item_id)
    shift = timedelta(minutes=minutes)
    moves = [Move(first.id, first.title, first.starts_at, first.starts_at + shift, first.ends_at + shift)]
    free_from = first.ends_at + shift
    later = sorted((i for i in items if i.id != item_id and i.venue_id == first.venue_id and i.movable
                    and i.starts_at >= first.starts_at), key=lambda i: i.starts_at)
    for item in later:
        if item.starts_at >= free_from:
            break
        slide = free_from - item.starts_at
        moves.append(Move(item.id, item.title, item.starts_at, item.starts_at + slide, item.ends_at + slide))
        free_from = item.ends_at + slide
    return moves


def swap(a: Item, b: Item) -> list[Move]:
    """Trade places in the same stretch of time, keeping each item's own length and the gap between them."""
    first, second = sorted((a, b), key=lambda i: i.starts_at)
    gap = second.starts_at - first.ends_at
    early_end = first.starts_at + (second.ends_at - second.starts_at)
    late_start = early_end + gap
    return [
        Move(second.id, second.title, second.starts_at, first.starts_at, early_end),
        Move(first.id, first.title, first.starts_at, late_start, late_start + (first.ends_at - first.starts_at)),
    ]
