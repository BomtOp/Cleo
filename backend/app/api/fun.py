"""The playful parts: cheers for whoever is on stage, stamps, squads and how it felt."""
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import exists, func, select
from sqlalchemy.dialects.postgresql import insert

from ..core.errors import conflict, not_found
from ..core.permissions import event_role
from ..core.security import DB, Me
from ..models import (
    Assignment,
    Cheer,
    Event,
    Photo,
    Registration,
    RunItem,
    Squad,
    SquadMember,
    Task,
    User,
    Vibe,
)
from ..services.notify import tell
from .clubs import get_or_404
from .photos import need_part, open_event

router = APIRouter(prefix="/events/{event_id}", tags=["fun"])


# ---- cheers

class Cheers(BaseModel):
    count: int = Field(ge=1, le=50)  # taps are counted on the phone and sent together


@router.post("/schedule/{item_id}/cheer")
def cheer(event_id: int, item_id: int, body: Cheers, user: Me, db: DB):
    e = open_event(db, user, event_id)
    need_part(db, user, e)
    item = get_or_404(db, RunItem, item_id, "session", event_id=e.id)
    if item.status != "live":
        raise conflict("not_on", "They're not on stage right now.")
    add = insert(Cheer).values(run_item_id=item.id, user_id=user.id, count=body.count)
    mine = db.scalar(add.on_conflict_do_update(index_elements=["run_item_id", "user_id"], set_={
        "count": func.least(50, Cheer.count + body.count)}).returning(Cheer.count))
    db.commit()
    return {"mine": mine, "total": db.scalar(select(func.sum(Cheer.count)).where(Cheer.run_item_id == item.id))}


# ---- stamps

def stamps(db, user: User, e: Event) -> list[dict]:
    """Every stamp comes from something Cleo saw happen. There's no button to claim one."""
    has = lambda *where: bool(db.scalar(select(exists().where(*where))))
    reg = Registration.event_id == e.id, Registration.user_id == user.id, Registration.status == "confirmed"
    return [
        {"key": "ticket", "title": "I'm in", "how": "Get a ticket", "got": has(*reg)},
        {"key": "door", "title": "Made it", "how": "Show your ticket at the door", "got": has(*reg, Registration.checked_in_at.is_not(None))},
        {"key": "cheer", "title": "Loudest seat", "how": "Cheer for someone on stage", "got": has(
            Cheer.user_id == user.id, Cheer.run_item_id == RunItem.id, RunItem.event_id == e.id)},
        {"key": "photo", "title": "Say cheese", "how": "Add a photo to the album", "got": has(
            Photo.event_id == e.id, Photo.user_id == user.id, Photo.kind == "album", ~Photo.hidden)},
        {"key": "squad", "title": "Not alone", "how": "Join a squad", "got": has(
            SquadMember.event_id == e.id, SquadMember.user_id == user.id)},
        {"key": "help", "title": "Backstage", "how": "Finish a shift or a small job", "got": has(
            Assignment.task_id == Task.id, Task.event_id == e.id, Assignment.user_id == user.id, Assignment.status == "completed")},
    ]


@router.get("/fun")
def fun(event_id: int, user: Me, db: DB):
    """Everything playful about one event, for the person looking."""
    e = open_event(db, user, event_id)
    cheers = {i: {"total": t, "mine": m or 0} for i, t, m in db.execute(select(
        Cheer.run_item_id, func.sum(Cheer.count), func.sum(Cheer.count).filter(Cheer.user_id == user.id)).join(
            RunItem, RunItem.id == Cheer.run_item_id).where(RunItem.event_id == e.id).group_by(Cheer.run_item_id))}
    mine = db.get(Vibe, (e.id, user.id))
    inside = event_role(db, user, e) not in ("guest", "crew")
    return {
        "stamps": stamps(db, user, e), "cheers": cheers, "vibe": {"vibe": mine.vibe, "note": mine.note} if mine else None,
        "vibes": dict(db.execute(select(Vibe.vibe, func.count()).where(Vibe.event_id == e.id).group_by(Vibe.vibe)).all()),
        # Notes go to the organisers without a name on them.
        "notes": list(db.scalars(select(Vibe.note).where(Vibe.event_id == e.id, Vibe.note != "").order_by(func.md5(Vibe.note)))) if inside else [],
    }


@router.get("/stamps")
def my_stamps(event_id: int, user: Me, db: DB):
    return stamps(db, user, open_event(db, user, event_id))


class Felt(BaseModel):
    vibe: Literal["electric", "fun", "chill", "meh"]
    note: str = Field("", max_length=300)


@router.put("/vibe")
def set_vibe(event_id: int, body: Felt, user: Me, db: DB):
    e = open_event(db, user, event_id)
    need_part(db, user, e)
    if e.status == "approved":
        raise conflict("not_yet", "It hasn't started yet. Tell us after.")
    v = {"vibe": body.vibe, "note": body.note.strip()}
    db.execute(insert(Vibe).values(event_id=e.id, user_id=user.id, **v).on_conflict_do_update(
        index_elements=["event_id", "user_id"], set_=v))
    db.commit()
    return {"ok": True}


# ---- squads

@router.get("/squads")
def squads(event_id: int, user: Me, db: DB):
    """Names are only shown to people in the same squad. Everyone else sees how many places are left."""
    e = open_event(db, user, event_id)
    out = []
    for s in db.scalars(select(Squad).where(Squad.event_id == e.id).order_by(Squad.id)):
        mine = any(m.user_id == user.id for m in s.members)
        out.append({"id": s.id, "name": s.name, "meet": s.meet, "size": s.size, "count": len(s.members), "mine": mine,
                    "people": [{"id": m.user_id, "name": m.user.name, "handles": m.user.handles} for m in s.members] if mine else []})
    return sorted(out, key=lambda s: (not s["mine"], s["count"] >= s["size"]))


class NewSquad(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    meet: str = Field(min_length=3, max_length=120)
    size: int = Field(5, ge=2, le=8)


def _free_to_join(db, user: User, event_id: int) -> Event:
    e = open_event(db, user, event_id)
    need_part(db, user, e)
    if e.status not in ("approved", "live"):
        raise conflict("over", "This event is over.")
    if db.get(SquadMember, (e.id, user.id)):
        raise conflict("in_squad", "You're already in a squad. Leave it first.")
    return e


@router.post("/squads", status_code=201)
def start_squad(event_id: int, body: NewSquad, user: Me, db: DB):
    e = _free_to_join(db, user, event_id)
    s = Squad(event_id=e.id, **body.model_dump())
    db.add(s)
    db.flush()
    db.add(SquadMember(event_id=e.id, user_id=user.id, squad_id=s.id))
    db.commit()
    return {"id": s.id}


@router.post("/squads/{squad_id}/join")
def join_squad(event_id: int, squad_id: int, user: Me, db: DB):
    e = _free_to_join(db, user, event_id)
    s = db.scalar(select(Squad).where(Squad.id == squad_id, Squad.event_id == e.id).with_for_update())  # one at a time
    if s is None:
        raise not_found("squad")
    if len(s.members) >= s.size:
        raise conflict("squad_full", "Someone just took the last place in that squad.")
    others = [m.user_id for m in s.members]
    db.add(SquadMember(event_id=e.id, user_id=user.id, squad_id=s.id))
    tell(db, others, f"{user.name} joined {s.name}", s.meet, link=f"/events/{e.id}/squads", event_id=e.id)
    db.commit()
    return {"ok": True}


@router.post("/squads/leave")
def leave_squad(event_id: int, user: Me, db: DB):
    e = open_event(db, user, event_id)
    m = db.get(SquadMember, (e.id, user.id))
    if m is None:
        raise not_found("squad")
    s = db.scalar(select(Squad).where(Squad.id == m.squad_id).with_for_update())
    db.delete(m)
    db.flush()
    db.refresh(s)
    if not s.members:
        db.delete(s)
    db.commit()
    return {"ok": True}
