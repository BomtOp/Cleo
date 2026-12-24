"""Running the photos: albums, checking what people add, the public page, and the memory wall."""
import re
import secrets
import zipfile
from collections import Counter
from io import BytesIO

import segno
from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from ..core.config import settings
from ..core.errors import conflict, invalid, not_found
from ..core.history import audit
from ..core.permissions import PUBLIC, may_run, need_area
from ..core.security import DB, Me
from ..models import Album, Assignment, Club, Event, EventPost, EventTeam, Photo, PhotoMark, RunItem, Task, User
from ..services.notify import tell
from .clubs import get_or_404
from .files import download
from .photos import CATEGORIES, Category, open_event

router = APIRouter(tags=["photos"])
IN_ZIP = 120
SHOWN = (Photo.kind == "album", ~Photo.hidden, Photo.state == "approved")
hearts = select(func.count()).select_from(PhotoMark).where(PhotoMark.photo_id == Photo.id, PhotoMark.kind == "love").scalar_subquery()


# ---- albums

class AlbumIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    category: Category = "other"
    note: str = Field("", max_length=300)
    is_public: bool = False


@router.post("/events/{event_id}/albums", status_code=201)
def add_album(event_id: int, body: AlbumIn, user: Me, db: DB):
    e = need_area(db, user, event_id, "photos")
    if db.scalar(select(func.count()).select_from(Album).where(Album.event_id == e.id)) >= 30:
        raise conflict("enough", "That's 30 albums already.")
    a = Album(event_id=e.id, code=secrets.token_urlsafe(9), created_by=user.id, **body.model_dump())
    db.add(a)
    db.commit()
    return {"id": a.id, "code": a.code}


def _album(db, user: User, album_id: int) -> tuple[Album, Event]:
    a = get_or_404(db, Album, album_id, "album")
    return a, need_area(db, user, a.event_id, "photos")


@router.put("/albums/{album_id}")
def change_album(album_id: int, body: AlbumIn, user: Me, db: DB):
    a, e = _album(db, user, album_id)
    if body.is_public != a.is_public:
        audit(db, "album_public" if body.is_public else "album_private", "album", a.id, a.name, actor_id=user.id, event_id=e.id)
        if not body.is_public:
            a.code = secrets.token_urlsafe(9)  # printed codes for it stop working
    for k, v in body.model_dump().items():
        setattr(a, k, v)
    db.commit()
    return {"code": a.code}


@router.delete("/albums/{album_id}")
def drop_album(album_id: int, user: Me, db: DB):
    """The photos stay; they just aren't in this album any more."""
    a, e = _album(db, user, album_id)
    audit(db, "album_deleted", "album", a.id, a.name, actor_id=user.id, event_id=e.id)
    db.delete(a)
    db.commit()
    return {"ok": True}


# ---- checking and sorting

class PhotoEdit(BaseModel):
    """Only what's sent changes."""
    caption: str | None = Field(None, max_length=140)
    credit: str | None = Field(None, max_length=80)
    album_id: int | None = None
    category: Category | None = None
    agreed: bool | None = None
    featured: bool | None = None


@router.patch("/photos/{photo_id}")
def edit_photo(photo_id: int, body: PhotoEdit, user: Me, db: DB):
    p = get_or_404(db, Photo, photo_id, "photo", kind="album")
    e = open_event(db, user, p.event_id)
    manage = may_run(db, user, e, "photos")
    if not manage and p.user_id != user.id:
        raise not_found("photo")
    new = body.model_dump(exclude_unset=True)
    if not manage and new.keys() & {"featured", "album_id"}:
        raise conflict("not_yours", "Only the media team can feature a photo or move it between albums.")
    if new.get("album_id"):
        get_or_404(db, Album, new["album_id"], "album", event_id=e.id)
    if new.get("featured") and p.state != "approved":
        raise conflict("not_approved", "Approve it before you feature it.")
    for k, v in new.items():
        if v is None and k != "album_id":
            raise invalid("That can't be empty.")
        setattr(p, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    return {"ok": True}


class Verdict(BaseModel):
    photo_ids: list[int] = Field(min_length=1, max_length=100)
    yes: bool


@router.post("/events/{event_id}/album/check")
def check_photos(event_id: int, body: Verdict, user: Me, db: DB):
    e = need_area(db, user, event_id, "photos")
    rows = db.scalars(select(Photo).where(Photo.id.in_(body.photo_ids), Photo.event_id == e.id, Photo.kind == "album").with_for_update()).all()
    state, told = "approved" if body.yes else "rejected", Counter()
    for p in rows:
        if p.state != state:
            p.state = state
            p.featured = p.featured and body.yes
            told[p.user_id] += 1
    for uid, n in told.items():
        if uid != user.id:
            many = "Your photo is" if n == 1 else f"{n} of your photos are"
            tell(db, [uid], f"{many} in the {e.name} album" if body.yes else f"{many} not going in the {e.name} album", "" if body.yes else "The media team chose not to use it.", link=f"/events/{e.id}/album", event_id=e.id)
    if told:
        audit(db, f"photos_{state}", "event", e.id, f"{sum(told.values())} photos", actor_id=user.id, event_id=e.id)
    db.commit()
    return {"changed": sum(told.values())}


@router.post("/events/{event_id}/album/checking")
def set_checking(event_id: int, on: bool, user: Me, db: DB):
    e = need_area(db, user, event_id, "photos")
    e.check_photos = on
    audit(db, "photo_checks", "event", e.id, "Photos wait for a yes" if on else "Photos show straight away", actor_id=user.id, event_id=e.id)
    db.commit()
    return {"ok": True}


@router.get("/events/{event_id}/album/desk")
def media_desk(event_id: int, user: Me, db: DB):
    """What came in, what's waiting, and which parts of the event nobody has photographed yet."""
    e = need_area(db, user, event_id, "photos", look=True)
    rows = db.execute(select(Photo.category, Photo.state, Photo.clip_type != "", Photo.user_id, Photo.featured, Photo.hidden, Photo.agreed, func.length(Photo.full) + func.length(Photo.thumb) + func.coalesce(func.length(Photo.clip), 0))
                      .where(Photo.event_id == e.id, Photo.kind == "album")).all()
    ok = Counter(r[0] for r in rows if r[1] == "approved" and not r[5])
    # A person counts for the department they hold a place or a shift in.
    teams = dict(db.execute(select(EventTeam.id, EventTeam.name).where(EventTeam.event_id == e.id)).all())
    of = dict(db.execute(select(Assignment.user_id, func.min(Task.team_id)).join(Task).where(Task.event_id == e.id, Task.team_id.is_not(None)).group_by(Assignment.user_id)).all())
    of |= dict(db.execute(select(EventPost.user_id, func.min(EventPost.team_id)).where(EventPost.event_id == e.id, EventPost.team_id.is_not(None)).group_by(EventPost.user_id)).all())
    by_team = Counter(teams.get(of.get(r[3]), "Guests and others") for r in rows)
    who = dict(db.execute(select(User.id, User.name).where(User.id.in_({r[3] for r in rows}))).all())
    return {"uploaded": len(rows), "waiting": sum(r[1] == "waiting" for r in rows), "approved": sum(r[1] == "approved" for r in rows), "rejected": sum(r[1] == "rejected" for r in rows), "videos": sum(r[2] for r in rows),
            "featured": sum(r[4] for r in rows), "public_ready": sum(r[1] == "approved" and r[6] and not r[5] for r in rows), "bytes": sum(r[7] for r in rows), "checked": e.check_photos,
            "missing": [{"key": k, "name": v} for k, v in CATEGORIES.items() if k != "other" and not ok[k]], "teams": [{"name": n, "photos": c} for n, c in by_team.most_common()],
            "people": [{"id": i, "name": who[i], "photos": c} for i, c in Counter(r[3] for r in rows).most_common(8)]}


# ---- videos

@router.get("/clips/{key}")
def clip(key: str, request: Request, db: DB):
    """Phones ask for a video in pieces, so ranges have to work."""
    p = db.scalar(select(Photo).where(Photo.key == key, ~Photo.hidden, Photo.clip_type != ""))
    if p is None:
        raise not_found("video")
    size, head = len(p.clip), {"Accept-Ranges": "bytes", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"}
    asked = request.headers.get("range", "")
    if asked.startswith("bytes=") and "," not in asked:
        a, _, z = asked[6:].partition("-")
        try:
            start = int(a) if a else max(0, size - int(z))
            end = min(int(z), size - 1) if a and z else size - 1
        except ValueError:
            start, end = 0, size - 1
        if start > end or start >= size:
            return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
        return Response(p.clip[start:end + 1], status_code=206, media_type=p.clip_type, headers={**head, "Content-Range": f"bytes {start}-{end}/{size}"})
    return Response(p.clip, media_type=p.clip_type, headers=head)


# ---- codes to print

@router.get("/qr.svg")
def qr(path: str):
    """A code that opens one of Cleo's own pages. It won't make one for any other site."""
    if not re.fullmatch(r"/(albums|kit|verify|invite|e)/[\w-]{1,80}", path):
        raise not_found("page")
    out = BytesIO()
    segno.make(settings.web_origin + path, error="m").save(out, kind="svg", scale=6, border=2, dark="#17131F", light="#ffffff")
    return Response(out.getvalue(), media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=3600"})


# ---- the memory wall and the public page

def small(p: Photo) -> dict:
    return {"id": p.id, "key": p.key, "caption": p.caption, "by": p.credit or p.user.name, "width": p.width, "height": p.height, "clip": p.clip_type, "featured": p.featured}


@router.get("/events/{event_id}/wall")
def wall(event_id: int, user: Me, db: DB):
    """The event told in photos, from getting ready to the closing."""
    e = open_event(db, user, event_id)
    rows = db.scalars(select(Photo).where(Photo.event_id == e.id, *SHOWN).order_by(Photo.featured.desc(), hearts.desc(), Photo.id)).all()
    items = db.scalars(select(RunItem).where(RunItem.event_id == e.id, RunItem.status != "cancelled").order_by(RunItem.starts_at)).all()
    chapters = [{"key": k, "name": name, "photos": [small(p) for p in rows if p.category == k][:12], "all": sum(p.category == k for p in rows)} for k, name in CATEGORIES.items()]
    return {"starts_at": e.starts_at, "ends_at": e.ends_at, "poster": e.poster, "count": len(rows), "best": [small(p) for p in rows if p.featured][:6], "chapters": [c for c in chapters if c["photos"]],
            "programme": [{"title": i.title, "at": i.starts_at} for i in items], "photographers": [n for n, _ in Counter(p.credit or p.user.name for p in rows).most_common(12)]}


@router.get("/public/albums/{code}")
def public_album(code: str, db: DB):
    """Open to anyone with the link, so only approved photos whose people agreed are here, and no account names beyond the credit."""
    a = db.scalar(select(Album).where(Album.code == code, Album.is_public))
    e = db.get(Event, a.event_id) if a else None
    if e is None or e.status not in PUBLIC:
        raise not_found("album")
    rows = db.scalars(select(Photo).where(Photo.album_id == a.id, Photo.agreed, *SHOWN).order_by(Photo.featured.desc(), Photo.id)).all()
    return {"name": a.name, "note": a.note, "event": {"name": e.name, "slug": e.slug, "starts_at": e.starts_at, "club": db.get(Club, e.club_id).name}, "photos": [small(p) for p in rows]}


# ---- taking them home

def _zip(db, where: tuple) -> bytes:
    out = BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:  # a JPEG doesn't get smaller
        ids = db.scalars(select(Photo.id).where(*where, *SHOWN).order_by(Photo.featured.desc(), Photo.id).limit(IN_ZIP)).all()
        for n, i in enumerate(ids, 1):  # one at a time, so the server never holds them all twice
            p = db.get(Photo, i)
            z.writestr(f"{n:03} {CATEGORIES[p.category]}, {''.join(c for c in p.credit or p.user.name if c.isalnum() or c == ' ')}.jpg", p.full)
            db.expunge(p)
    return out.getvalue()


@download("photos")
def all_photos(db, user: User, item: int):
    e = need_area(db, user, item, "photos", look=True)
    return f"{e.name} photos.zip", "application/zip", lambda: _zip(db, (Photo.event_id == e.id,))


@download("album")
def one_album(db, user: User, item: int):
    a = get_or_404(db, Album, item, "album")
    e = open_event(db, user, a.event_id)
    return f"{e.name}, {a.name}.zip", "application/zip", lambda: _zip(db, (Photo.album_id == a.id,))


@download("photo")
def one_photo(db, user: User, item: int):
    p = get_or_404(db, Photo, item, "photo", kind="album")
    e = open_event(db, user, p.event_id)
    if (p.hidden or p.state != "approved") and p.user_id != user.id and not may_run(db, user, e, "photos"):
        raise not_found("photo")
    if p.clip_type:
        return f"{e.name} {p.id}.{'webm' if 'webm' in p.clip_type else 'mp4'}", p.clip_type, lambda: p.clip
    return f"{e.name} {p.id}.jpg", "image/jpeg", lambda: p.full
