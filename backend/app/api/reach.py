"""How an event reaches people and hears back: shared links, reviews, the suggestion box and speakers."""
import secrets
from typing import Annotated, Literal
from urllib.parse import urlparse

from fastapi import APIRouter, Request, Response
from pydantic import AfterValidator, BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert

from ..core.db import now
from ..core.errors import AppError, conflict, forbidden, not_found
from ..core.history import audit
from ..core.idempotency import Key, once
from ..core.permissions import MANAGE, PUBLIC, event_role, get_event
from ..core.security import DB, Me
from ..models import (
    Announcement,
    Club,
    Event,
    Idea,
    IdeaVote,
    Photo,
    Registration,
    Review,
    ReviewReport,
    RunItem,
    ShareLink,
    Speaker,
    User,
)
from ..services import card
from ..services.crew import organisers
from ..services.notify import tell
from ..services.pictures import shrink
from ..services.planning import lock_event
from .clubs import get_or_404
from .events import rating
from .identity import _throttle
from .photos import Upload, open_event

router = APIRouter(tags=["reach"])
REPORTS_TO_HIDE = 3


# ---- shared links

def came(db, link_id) -> int:
    return db.scalar(select(func.count()).select_from(Registration).where(
        Registration.share_id == link_id, Registration.status == "confirmed"))


@router.post("/events/{event_id}/share")
def my_link(event_id: int, user: Me, db: DB):
    """Everyone gets their own link, made the first time they share."""
    e = open_event(db, user, event_id)
    if e.status not in PUBLIC:
        raise conflict("not_public", "The page opens to everyone once the event is approved. Share it then.")
    db.execute(insert(ShareLink).values(event_id=e.id, user_id=user.id, code=secrets.token_urlsafe(6), visits=0).on_conflict_do_nothing())
    db.commit()
    link = db.scalar(select(ShareLink).where(ShareLink.event_id == e.id, ShareLink.user_id == user.id))
    return {"path": f"/e/{e.slug}?by={link.code}", "code": link.code, "visits": link.visits, "joined": came(db, link.id),
            "club_handles": db.get(Club, e.club_id).handles, "my_handles": user.handles}


@router.post("/public/share/{code}/visit")
def visit(code: str, db: DB, request: Request):
    """Counted once an hour for each visitor, so refreshing doesn't make anyone look popular."""
    try:
        _throttle(f"visit:{code}:{request.headers.get('x-forwarded-for', '') or request.client.host}", 1, 3600)
    except AppError:
        return {"ok": True}
    db.execute(update(ShareLink).where(ShareLink.code == code).values(visits=ShareLink.visits + 1))
    db.commit()
    return {"ok": True}


@router.get("/public/events/{slug}/card.jpg")
def share_card(slug: str, db: DB, story: bool = False):
    """The picture that appears with a pasted link, or a tall one to put in a story."""
    e = db.scalar(select(Event).where(Event.slug == slug, Event.status.in_(PUBLIC)))
    if e is None:
        raise not_found("event")
    club = db.get(Club, e.club_id)
    poster = db.scalar(select(Photo.full).where(Photo.key == e.poster)) if e.poster else None
    return Response(card.draw(e.name, club.name, club.colour, e.starts_at, e.price, poster, story=story), media_type="image/jpeg",
                    headers={"Cache-Control": "public, max-age=600"})


@router.get("/events/{event_id}/shares")
def shares(event_id: int, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    rows = [{"name": x.user.name, "user_id": x.user_id, "visits": x.visits, "joined": came(db, x.id)}
            for x in db.scalars(select(ShareLink).where(ShareLink.event_id == e.id))]
    return sorted(rows, key=lambda r: (-r["joined"], -r["visits"], r["name"]))


@router.get("/public/news/{news_id}")
def public_news(news_id: int, db: DB):
    """A club's public announcement as a page of its own, so it can be shared like a poster."""
    a = db.get(Announcement, news_id)
    if a is None or not a.is_public:
        raise not_found("announcement")
    club, e = db.get(Club, a.club_id), db.get(Event, a.event_id) if a.event_id else None
    return {"id": a.id, "title": a.title, "body": a.body, "created_at": a.created_at,
            "club": {"id": club.id, "name": club.name, "colour": club.colour, "handles": club.handles},
            "event": {"id": e.id, "slug": e.slug, "name": e.name, "poster": e.poster, "starts_at": e.starts_at, "status": e.status,
                      "colour": club.colour} if e and e.status in PUBLIC else None}


# ---- reviews

def may_review(db, user: User, e: Event) -> str | None:
    """Why not, or None if they may."""
    if e.status not in ("wrap_up", "closed") and e.ends_at > now():
        return "You can rate it once it's over."
    if event_role(db, user, e) in MANAGE:
        return "You ran this one, so your stars wouldn't be fair."
    r = db.scalar(select(Registration).where(
        Registration.event_id == e.id, Registration.user_id == user.id, Registration.status == "confirmed"))
    if r is None:
        return "Only people who went can rate it."
    # Some clubs don't scan tickets. Then a ticket is the best proof there is.
    scanned = db.scalar(select(Registration.id).where(Registration.event_id == e.id, Registration.checked_in_at.is_not(None)).limit(1))
    if scanned and r.checked_in_at is None:
        return "Your ticket wasn't scanned at the door, so we can't tell if you went."
    return None


def review_out(x: Review, *, full_name: bool = True) -> dict:
    return {"id": x.id, "stars": x.stars, "text": x.text, "reply": x.reply, "created_at": x.created_at,
            "by": x.user.name if full_name else x.user.name.split()[0]}


def club_before(db, e: Event) -> dict:
    """How this club's earlier events went, for people deciding whether to come to the next one."""
    return rating(db, Review.event_id.in_(select(Event.id).where(Event.club_id == e.club_id, Event.id != e.id)))


@router.get("/events/{event_id}/reviews")
def reviews(event_id: int, user: Me, db: DB):
    e = open_event(db, user, event_id)
    office = user.campus_role == "admin"
    q = select(Review).where(Review.event_id == e.id)
    rows = db.scalars((q if office else q.where(~Review.hidden)).order_by(Review.created_at.desc(), Review.id.desc())).all()
    mine = db.scalar(select(Review).where(Review.event_id == e.id, Review.user_id == user.id))
    reported = set(db.scalars(select(ReviewReport.review_id).where(ReviewReport.user_id == user.id)))
    counts = dict(db.execute(select(ReviewReport.review_id, func.count()).group_by(ReviewReport.review_id)).all()) if office else {}
    seen = [x.stars for x in rows if not x.hidden]
    return rating(db, Review.event_id == e.id) | {
        "spread": [seen.count(n) for n in (5, 4, 3, 2, 1)], "club": {"name": db.get(Club, e.club_id).name, **club_before(db, e)},
        "mine": review_out(mine) | {"hidden": mine.hidden} if mine else None, "why_not": may_review(db, user, e),
        "can_reply": event_role(db, user, e) in MANAGE, "can_judge": office,
        "reviews": [review_out(x) | {"mine": x.user_id == user.id, "reported": x.id in reported,
                                     **({"hidden": x.hidden, "reports": counts.get(x.id, 0)} if office else {})} for x in rows]}


class Stars(BaseModel):
    stars: int = Field(ge=1, le=5)
    text: str = Field("", max_length=600)


@router.put("/events/{event_id}/review")
def write_review(event_id: int, body: Stars, user: Me, db: DB):
    e = open_event(db, user, event_id)
    if why := may_review(db, user, e):
        raise forbidden(why)
    v = {"stars": body.stars, "text": body.text.strip()}
    db.execute(insert(Review).values(event_id=e.id, user_id=user.id, reply="", hidden=False, checked=False, **v).on_conflict_do_update(
        index_elements=["event_id", "user_id"], set_=v | {"created_at": now(), "checked": False}))
    db.commit()
    return {"ok": True}


@router.delete("/events/{event_id}/review")
def delete_review(event_id: int, user: Me, db: DB):
    x = db.scalar(select(Review).where(Review.event_id == event_id, Review.user_id == user.id))
    if x is None:
        raise not_found("review")
    if x.hidden:
        raise conflict("hidden", "The campus office is looking at this one, so it can't be taken back.")
    db.delete(x)
    db.commit()
    return {"ok": True}


def _review(db, user: User, review_id: int) -> tuple[Review, Event]:
    x = db.get(Review, review_id)
    if x is None or (x.hidden and user.campus_role != "admin"):
        raise not_found("review")
    return x, open_event(db, user, x.event_id)


class Reply(BaseModel):
    text: str = Field("", max_length=400)


@router.put("/reviews/{review_id}/reply")
def reply_to_review(review_id: int, body: Reply, user: Me, db: DB):
    x, e = _review(db, user, review_id)
    get_event(db, user, e.id, *MANAGE)
    x.reply = body.text.strip()
    if x.reply:
        tell(db, [x.user_id], f"{e.name} replied to your review", x.reply, link=f"/events/{e.id}/reviews", event_id=e.id)
    db.commit()
    return {"ok": True}


@router.post("/reviews/{review_id}/report")
def report_review(review_id: int, user: Me, db: DB):
    """Organisers can't hide a review they don't like. Three reports hide it until the campus office has read it."""
    x, e = _review(db, user, review_id)
    db.refresh(x, with_for_update=True)
    db.execute(insert(ReviewReport).values(review_id=x.id, user_id=user.id).on_conflict_do_nothing())
    n = db.scalar(select(func.count()).select_from(ReviewReport).where(ReviewReport.review_id == x.id))
    if n >= REPORTS_TO_HIDE and not x.checked and not x.hidden:
        x.hidden = True
        office = db.scalars(select(User.id).where(User.institution_id == e.institution_id, User.campus_role == "admin"))
        tell(db, office, "A review was hidden after three reports", f"Decide if it stays. {e.name}.", link=f"/events/{e.id}/reviews", event_id=e.id)
    db.commit()
    return {"ok": True}


@router.post("/reviews/{review_id}/judge")
def judge_review(review_id: int, keep: bool, user: Me, db: DB):
    if user.campus_role != "admin":
        raise forbidden("Only the campus office decides this, so no club can bury a bad review.")
    x, e = _review(db, user, review_id)
    x.hidden, x.checked = not keep, keep
    audit(db, "review_kept" if keep else "review_hidden", "review", x.id, x.text or f"{x.stars} stars", actor_id=user.id, event_id=e.id)
    db.commit()
    return {"ok": True}


# ---- the suggestion box

IDEAS_EACH = 5


class Box(BaseModel):
    open: bool
    prompt: str = Field("", max_length=140)


@router.put("/events/{event_id}/ideas/box")
def set_box(event_id: int, body: Box, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    if body.open and e.status not in PUBLIC:
        raise conflict("not_public", "Guests can't see this event yet. Open the box once it's approved.")
    e.ideas_open, e.ideas_prompt = body.open, body.prompt.strip()
    db.commit()
    return {"ok": True}


@router.get("/events/{event_id}/ideas")
def ideas(event_id: int, user: Me, db: DB):
    """The cards still to swipe, and the ranking. Guests see the ranking after they've swiped,
    so that they say what they think and not what everyone else thinks."""
    e = open_event(db, user, event_id)
    manage = event_role(db, user, e) in MANAGE
    q = select(Idea).where(Idea.event_id == e.id)
    rows = db.scalars(q if manage else q.where(~Idea.hidden)).all()
    votes = {i: (up, down, bad) for i, up, down, bad in db.execute(select(
        IdeaVote.idea_id, func.count().filter(IdeaVote.up), func.count().filter(~IdeaVote.up), func.count().filter(IdeaVote.reported)).where(
            IdeaVote.idea_id.in_([x.id for x in rows])).group_by(IdeaVote.idea_id))}
    mine = dict(db.execute(select(IdeaVote.idea_id, IdeaVote.up).where(IdeaVote.user_id == user.id)).all())

    def out(x: Idea) -> dict:
        up, down, bad = votes.get(x.id, (0, 0, 0))
        return {"id": x.id, "text": x.text, "status": x.status, "reply": x.reply, "up": up, "down": down, "mine": x.user_id == user.id,
                "my_vote": mine.get(x.id), **({"hidden": x.hidden, "reports": bad, "by": x.user.name} if manage else {})}

    waiting = [x for x in rows if x.status == "open" and not x.hidden and x.id not in mine and x.user_id != user.id]
    # Cards with the fewest swipes come first, so a late idea gets the same chance as an early one.
    waiting.sort(key=lambda x: (sum(votes.get(x.id, (0, 0, 0))[:2]), x.id))
    deck = [{"id": x.id, "text": x.text} for x in waiting] if e.ideas_open else []
    # Most support first. When two are level, the one fewer people turned down wins.
    ranked = sorted(map(out, rows), key=lambda i: (-i["up"], i["down"], i["id"]))
    return {"open": e.ideas_open, "prompt": e.ideas_prompt, "can_manage": manage, "deck": deck, "swiped": len(mine.keys() & {x.id for x in rows}),
            "people": db.scalar(select(func.count(func.distinct(IdeaVote.user_id))).where(IdeaVote.idea_id.in_([x.id for x in rows]))),
            "ranked": ranked if manage or not deck else [], "left": IDEAS_EACH - sum(x.user_id == user.id for x in rows)}


class NewIdea(BaseModel):
    text: str = Field(min_length=4, max_length=140)


@router.post("/events/{event_id}/ideas", status_code=201)
def add_idea(event_id: int, body: NewIdea, user: Me, db: DB, key: Key = None):
    e = open_event(db, user, event_id)
    text = " ".join(body.text.split())

    def work():
        lock_event(db, e)  # makes the limit and the check for twins exact
        if not e.ideas_open:
            raise conflict("box_closed", "The suggestion box is closed.")
        if db.scalar(select(func.count()).select_from(Idea).where(Idea.event_id == e.id, Idea.user_id == user.id)) >= IDEAS_EACH:
            raise conflict("enough", f"That's {IDEAS_EACH} ideas from you. Swipe on other people's for now.")
        if db.scalar(select(Idea.id).where(Idea.event_id == e.id, func.lower(Idea.text) == text.lower())):
            raise conflict("twin", "Someone already suggested that. Swipe right on it.")
        x = Idea(event_id=e.id, user_id=user.id, text=text)
        db.add(x)
        db.flush()
        return {"id": x.id}

    return once(db, user, key, work)


def _idea(db, user: User, idea_id: int) -> tuple[Idea, Event, bool]:
    x = db.get(Idea, idea_id)
    if x is None:
        raise not_found("idea")
    e = open_event(db, user, x.event_id)
    manage = event_role(db, user, e) in MANAGE
    if x.hidden and not manage:
        raise not_found("idea")
    return x, e, manage


class Swipe(BaseModel):
    up: bool


@router.put("/ideas/{idea_id}/vote")
def swipe(idea_id: int, body: Swipe, user: Me, db: DB):
    x, e, _ = _idea(db, user, idea_id)
    if x.user_id == user.id:
        raise conflict("own_idea", "This one is yours. It's up to everyone else now.")
    if not e.ideas_open or x.status != "open":
        raise conflict("box_closed", "Voting on this one is over.")
    db.execute(insert(IdeaVote).values(idea_id=x.id, user_id=user.id, up=body.up, reported=False).on_conflict_do_update(
        index_elements=["idea_id", "user_id"], set_={"up": body.up}))
    db.commit()
    return {"ok": True}


@router.delete("/ideas/{idea_id}/vote")
def undo_swipe(idea_id: int, user: Me, db: DB):
    x, e, _ = _idea(db, user, idea_id)
    if not e.ideas_open or x.status != "open":
        raise conflict("box_closed", "Voting on this one is over.")
    if v := db.get(IdeaVote, (x.id, user.id)):
        db.delete(v)
        db.commit()
    return {"ok": True}


@router.post("/ideas/{idea_id}/report")
def report_idea(idea_id: int, user: Me, db: DB):
    x, e, _ = _idea(db, user, idea_id)
    db.refresh(x, with_for_update=True)
    db.execute(insert(IdeaVote).values(idea_id=x.id, user_id=user.id, up=False, reported=True).on_conflict_do_update(
        index_elements=["idea_id", "user_id"], set_={"up": False, "reported": True}))
    n = db.scalar(select(func.count()).select_from(IdeaVote).where(IdeaVote.idea_id == x.id, IdeaVote.reported))
    if n >= REPORTS_TO_HIDE and not x.hidden:
        x.hidden = True
        tell(db, organisers(db, e), "A suggestion was hidden after three reports", x.text, link=f"/events/{e.id}/ideas", event_id=e.id)
    db.commit()
    return {"ok": True}


class Verdict(BaseModel):
    status: Literal["open", "planned", "no"]
    reply: str = Field("", max_length=200)
    hidden: bool = False


@router.post("/ideas/{idea_id}/decide")
def decide_idea(idea_id: int, body: Verdict, user: Me, db: DB):
    x, e, manage = _idea(db, user, idea_id)
    if not manage:
        raise forbidden("Only this event's organisers can do that.")
    news = body.status == "planned" and x.status != "planned"
    x.status, x.reply, x.hidden = body.status, body.reply.strip(), body.hidden
    if news and not x.hidden:
        fans = db.scalars(select(IdeaVote.user_id).where(IdeaVote.idea_id == x.id, IdeaVote.up)).all()
        tell(db, [x.user_id], f"Your idea is happening at {e.name}!", x.text, link=f"/events/{e.id}/ideas", event_id=e.id)
        tell(db, set(fans) - {x.user_id}, f"You asked for it: {x.text}", f"It's happening at {e.name}.", link=f"/events/{e.id}/ideas", event_id=e.id)
    db.commit()
    return {"ok": True}


# ---- speakers

def https_only(url: str) -> str:
    u = urlparse(url.strip())
    if u.scheme != "https" or "." not in (u.hostname or "") or u.username or u.password:
        raise ValueError("Links have to start with https://")
    return url.strip()


class SpeakerIn(BaseModel):
    kind: Literal["chief_guest", "speaker", "performer", "judge", "host"] = "speaker"
    name: str = Field(min_length=2, max_length=80)
    designation: str = Field("", max_length=80)
    organisation: str = Field("", max_length=80)
    bio: str = Field("", max_length=800)
    part: str = Field("", max_length=200)
    links: list[Annotated[str, Field(max_length=300), AfterValidator(https_only)]] = Field([], max_length=4)
    session_ids: list[int] = Field([], max_length=20)


ORDER = {"chief_guest": 0, "speaker": 1, "judge": 2, "performer": 3, "host": 4}


def speakers_out(db, e: Event) -> list[dict]:
    rows = db.scalars(select(Speaker).where(Speaker.event_id == e.id)).all()
    rows.sort(key=lambda s: (ORDER.get(s.kind, 9), s.id))
    return [{"id": s.id, "kind": s.kind, "name": s.name, "designation": s.designation, "organisation": s.organisation, "bio": s.bio, "part": s.part,
             "links": s.links, "photo": s.photo, "checked": s.checked_by is not None,
             "sessions": [{"id": i.id, "title": i.title, "starts_at": i.starts_at, "status": i.status} for i in s.sessions if i.status != "cancelled"]}
            for s in rows]


@router.get("/events/{event_id}/speakers")
def speakers(event_id: int, user: Me, db: DB):
    return speakers_out(db, open_event(db, user, event_id))


def _fill(db, e: Event, s: Speaker, body: SpeakerIn) -> None:
    if s.id and (s.name, s.links) != (body.name, body.links):
        s.checked_by = None  # someone has to look at the new links
    for k, v in body.model_dump(exclude={"session_ids"}).items():
        setattr(s, k, v)
    s.sessions = list(db.scalars(select(RunItem).where(RunItem.event_id == e.id, RunItem.id.in_(body.session_ids))))


@router.post("/events/{event_id}/speakers", status_code=201)
def add_speaker(event_id: int, body: SpeakerIn, user: Me, db: DB):
    e = get_event(db, user, event_id, *MANAGE)
    if db.scalar(select(func.count()).select_from(Speaker).where(Speaker.event_id == e.id)) >= 60:
        raise conflict("enough", "That's 60 people already.")
    s = Speaker(event_id=e.id)
    _fill(db, e, s, body)
    db.add(s)
    db.commit()
    return {"id": s.id}


def _speaker(db, user: User, speaker_id: int) -> tuple[Speaker, Event]:
    s = db.get(Speaker, speaker_id)
    if s is None:
        raise not_found("person")
    return s, get_event(db, user, s.event_id, *MANAGE)


@router.put("/speakers/{speaker_id}")
def edit_speaker(speaker_id: int, body: SpeakerIn, user: Me, db: DB):
    s, e = _speaker(db, user, speaker_id)
    _fill(db, e, s, body)
    db.commit()
    return {"ok": True}


@router.post("/speakers/{speaker_id}/checked")
def check_speaker(speaker_id: int, on: bool, user: Me, db: DB):
    s, e = _speaker(db, user, speaker_id)
    if on and not s.links:
        raise conflict("no_links", "Add a link to their profile first.")
    s.checked_by = user.id if on else None
    audit(db, "speaker_checked" if on else "speaker_unchecked", "speaker", s.id, s.name, actor_id=user.id, event_id=e.id)
    db.commit()
    return {"ok": True}


def _drop_photo(db, s: Speaker) -> None:
    if old := s.photo and db.scalar(select(Photo).where(Photo.key == s.photo)):
        db.delete(old)
    s.photo = ""


@router.put("/speakers/{speaker_id}/photo")
def speaker_photo(speaker_id: int, body: Upload, user: Me, db: DB):
    s, e = _speaker(db, user, speaker_id)
    full, thumb, w, h = shrink(body.data)
    _drop_photo(db, s)
    p = Photo(key=secrets.token_urlsafe(16), event_id=e.id, user_id=user.id, kind="speaker", full=full, thumb=thumb, width=w, height=h)
    db.add(p)
    s.photo = p.key
    db.commit()
    return {"photo": s.photo}


@router.delete("/speakers/{speaker_id}")
def delete_speaker(speaker_id: int, user: Me, db: DB):
    s, _ = _speaker(db, user, speaker_id)
    _drop_photo(db, s)
    db.delete(s)
    db.commit()
    return {"ok": True}
