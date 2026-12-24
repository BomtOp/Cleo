"""The event's poster, and the album everyone adds to."""
import secrets
from typing import Literal

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert

from ..core.errors import conflict, forbidden, not_found
from ..core.history import audit
from ..core.idempotency import Key, once
from ..core.permissions import MANAGE, PUBLIC, event_role, get_event, may_run
from ..core.security import DB, Me
from ..models import Album, Event, EventPost, EventTeam, Photo, PhotoMark, Registration, User
from ..services.crew import organisers
from ..services.notify import tell
from ..services.pictures import film_cover, read_clip, shrink

router = APIRouter(tags=["photos"])
PER_PERSON, PER_EVENT, REPORTS_TO_HIDE = 20, 400, 3
MEDIA_TEAM_EACH = 150
CLIPS_PER_EVENT = 12
# In the order they happen, which is also the order of the memory wall.
CATEGORIES = {"before": "Getting ready", "backstage": "Backstage", "opening": "Inauguration", "guests": "Chief guests", "shows": "Performances", "contests": "Competitions", "audience": "The audience",
              "committee": "Organising committee", "volunteers": "Volunteers", "closing": "Closing ceremony", "other": "Everything else"}
Category = Literal["before", "backstage", "opening", "guests", "shows", "contests", "audience", "committee", "volunteers", "closing", "other"]


def open_event(db, user: User, event_id: int) -> Event:
    """An event this person can see. Unannounced ones stay hidden from guests."""
    e = get_event(db, user, event_id)
    if e.status not in PUBLIC and event_role(db, user, e) == "guest":
        raise not_found("event")
    return e


def is_part_of(db, user: User, e: Event) -> bool:
    """Working on it, or holding a ticket."""
    return event_role(db, user, e) != "guest" or bool(db.scalar(select(Registration.id).where(
        Registration.event_id == e.id, Registration.user_id == user.id, Registration.status == "confirmed")))


def need_part(db, user: User, e: Event) -> None:
    if not is_part_of(db, user, e):
        raise forbidden("Get a ticket first, then you can join in.")


class Upload(BaseModel):
    data: str  # the picture itself, as base64
    caption: str = Field("", max_length=140)


class AlbumUpload(Upload):
    album_id: int | None = None
    category: Category = "other"
    agreed: bool = False
    credit: str = Field("", max_length=80)
    clip: str | None = None  # a short video as base64; `data` is then a still from it, or empty


@router.get("/photos/{key}.jpg")
def picture(key: str, db: DB, small: bool = False):
    p = db.scalar(select(Photo).where(Photo.key == key, ~Photo.hidden))
    if p is None:
        raise not_found("photo")
    return Response(p.thumb if small else p.full, media_type="image/jpeg", headers={
        "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})


@router.put("/events/{event_id}/poster")
def set_poster(event_id: int, body: Upload, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    full, thumb, w, h = shrink(body.data)
    clear_poster(db, e)
    p = Photo(key=secrets.token_urlsafe(16), event_id=e.id, user_id=user.id, kind="poster", full=full, thumb=thumb, width=w, height=h)
    db.add(p)
    e.poster = p.key
    db.commit()
    return {"poster": e.poster}


@router.delete("/events/{event_id}/poster")
def remove_poster(event_id: int, user: Me, db: DB):
    clear_poster(db, get_event(db, user, event_id, *MANAGE))
    db.commit()
    return {"poster": ""}


def clear_poster(db, e: Event) -> None:
    for old in db.scalars(select(Photo).where(Photo.event_id == e.id, Photo.kind == "poster")):
        db.delete(old)
    e.poster = ""


def on_media_team(db, user: User, e: Event) -> bool:
    """The people whose job is taking photos get more room."""
    return bool(db.scalar(select(EventPost.id).join(EventTeam, EventTeam.id == EventPost.team_id).where(
        EventPost.event_id == e.id, EventPost.user_id == user.id, EventTeam.looks_after == "photos").limit(1)))


def photo_out(p: Photo, user: User, by: dict, manage: bool) -> dict:
    love, report = by.get((p.id, "love"), (0, False)), by.get((p.id, "report"), (0, False))
    return {"id": p.id, "key": p.key, "caption": p.caption, "width": p.width, "height": p.height, "by": p.credit or p.user.name, "added_by": p.user.name, "user_id": p.user_id,
            "mine": p.user_id == user.id, "created_at": p.created_at, "loves": love[0], "loved": love[1], "reported": report[1], "album_id": p.album_id, "category": p.category, "state": p.state,
            "featured": p.featured, "agreed": p.agreed, "clip": p.clip_type, **({"hidden": p.hidden, "reports": report[0]} if manage else {})}


@router.get("/events/{event_id}/album")
def album(event_id: int, user: Me, db: DB):
    """Every photo this person may see. Ones still waiting show only to whoever added them and whoever checks them."""
    e = open_event(db, user, event_id)
    manage = may_run(db, user, e, "photos")
    q = select(Photo).where(Photo.event_id == e.id, Photo.kind == "album")
    if not manage:
        q = q.where(~Photo.hidden, or_(Photo.state == "approved", Photo.user_id == user.id))
    rows = db.scalars(q.order_by(Photo.featured.desc(), Photo.id.desc())).all()
    marks = db.execute(select(PhotoMark.photo_id, PhotoMark.kind, func.count(), func.bool_or(PhotoMark.user_id == user.id)).where(
        PhotoMark.photo_id.in_([p.id for p in rows])).group_by(PhotoMark.photo_id, PhotoMark.kind)).all()
    by = {(m[0], m[1]): (m[2], m[3]) for m in marks}
    albums = db.scalars(select(Album).where(Album.event_id == e.id).order_by(Album.id)).all()
    return {"can_add": is_part_of(db, user, e), "can_manage": manage, "checked": e.check_photos, "categories": CATEGORIES,
            "albums": [{"id": a.id, "name": a.name, "category": a.category, "note": a.note, "is_public": a.is_public, "code": a.code if manage or a.is_public else ""} for a in albums],
            "photos": [photo_out(p, user, by, manage) for p in rows]}


@router.post("/events/{event_id}/album", status_code=201)
def add_photo(event_id: int, body: AlbumUpload, user: Me, db: DB, key: Key = None):
    e = open_event(db, user, event_id)
    need_part(db, user, e)
    clip, clip_type = read_clip(body.clip) if body.clip else (None, "")
    full, thumb, w, h = film_cover() if clip and not body.data else shrink(body.data)
    trusted = may_run(db, user, e, "photos")
    if body.album_id and not db.scalar(select(Album.id).where(Album.id == body.album_id, Album.event_id == e.id)):
        raise not_found("album")

    def work():
        # Holding the event row makes the limits exact, even when a whole hall uploads at once.
        db.execute(select(Event.id).where(Event.id == e.id).with_for_update())
        total, mine, clips = db.execute(select(func.count(), func.count().filter(Photo.user_id == user.id), func.count().filter(Photo.clip_type != "")).where(
            Photo.event_id == e.id, Photo.kind == "album")).one()
        most = MEDIA_TEAM_EACH if trusted or on_media_team(db, user, e) else PER_PERSON
        if mine >= most:
            raise conflict("album_full", f"That's {most} photos from you already. Take one down to add another.")
        if total >= PER_EVENT:
            raise conflict("album_full", "The album is full.")
        if clip and clips >= CLIPS_PER_EVENT:
            raise conflict("album_full", f"This event has its {CLIPS_PER_EVENT} videos already. Take one down to add another.")
        waiting = e.check_photos and not trusted
        p = Photo(key=secrets.token_urlsafe(16), event_id=e.id, user_id=user.id, kind="album", caption=body.caption.strip(), full=full, thumb=thumb, width=w, height=h, clip=clip, clip_type=clip_type,
                  album_id=body.album_id, category=body.category, agreed=body.agreed, credit=body.credit.strip(), state="waiting" if waiting else "approved")
        db.add(p)
        db.flush()
        return {"id": p.id, "state": p.state}

    return once(db, user, key, work)


def _photo(db, user: User, photo_id: int) -> tuple[Photo, Event, bool]:
    p = db.get(Photo, photo_id)
    if p is None or p.kind != "album":
        raise not_found("photo")
    e = open_event(db, user, p.event_id)
    manage = may_run(db, user, e, "photos")
    if (p.hidden or p.state != "approved") and not manage and p.user_id != user.id:
        raise not_found("photo")
    return p, e, manage


class Mark(BaseModel):
    kind: Literal["love", "report"]
    on: bool = True


@router.post("/photos/{photo_id}/mark")
def mark_photo(photo_id: int, body: Mark, user: Me, db: DB):
    p, e, _ = _photo(db, user, photo_id)
    if body.on:
        db.execute(insert(PhotoMark).values(photo_id=p.id, user_id=user.id, kind=body.kind).on_conflict_do_nothing())
    elif m := db.get(PhotoMark, (p.id, user.id, body.kind)):
        db.delete(m)
    db.flush()
    if body.kind == "report" and body.on:
        n = db.scalar(select(func.count()).select_from(PhotoMark).where(PhotoMark.photo_id == p.id, PhotoMark.kind == "report"))
        if n >= REPORTS_TO_HIDE:
            p.hidden = True
        if n in (1, REPORTS_TO_HIDE):
            tell(db, organisers(db, e), "A photo was reported" if n == 1 else "A photo was hidden after three reports",
                 f"Have a look at it in the {e.name} album.", link=f"/events/{e.id}/album", event_id=e.id)
    db.commit()
    return {"ok": True}


@router.post("/photos/{photo_id}/hidden")
def hide_photo(photo_id: int, on: bool, user: Me, db: DB):
    p, _, manage = _photo(db, user, photo_id)
    if not manage:
        raise forbidden("Only this event's organisers or media head can do that.")
    p.hidden = on
    if not on:  # looked at and fine: start counting again
        for m in db.scalars(select(PhotoMark).where(PhotoMark.photo_id == p.id, PhotoMark.kind == "report")):
            db.delete(m)
    audit(db, "photo_hidden" if on else "photo_shown", "photo", p.id, p.caption or "A photo", actor_id=user.id)
    db.commit()
    return {"ok": True}


@router.delete("/photos/{photo_id}")
def delete_photo(photo_id: int, user: Me, db: DB):
    p, _, manage = _photo(db, user, photo_id)
    if p.user_id != user.id and not manage:
        raise forbidden("Only the person who added it can delete it.")
    if p.user_id != user.id:
        audit(db, "photo_deleted", "photo", p.id, f"{p.user.name}'s photo", actor_id=user.id)
    db.delete(p)
    db.commit()
    return {"ok": True}
