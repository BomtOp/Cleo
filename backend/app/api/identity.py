import re
import time
from collections import defaultdict, deque
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Header, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, func, select

from ..core.config import settings
from ..core.db import now
from ..core.errors import AppError, invalid, not_found
from ..core.history import ASSIGNMENT_ON, audit
from ..core.permissions import RANK, club_role
from ..core.security import COOKIE, DB, Me, hash_password, read_token, start_session, token_hash, verify_password
from ..models import (
    Assignment,
    Availability,
    Certificate,
    Club,
    ClubMembership,
    Event,
    EventPost,
    EventTeam,
    Institution,
    LoginSession,
    Skill,
    Task,
    User,
    UserSkill,
)

router = APIRouter(tags=["identity"])

# Slows password guessing. Per process, which is enough for one server; use Redis with several.
_attempts: dict[str, deque] = defaultdict(deque)


def _throttle(key: str, limit: int = 10, seconds: int = 300, count: bool = True) -> None:
    if len(_attempts) > 10_000:  # forget people we haven't heard from in an hour
        for k in [k for k, v in _attempts.items() if not v or v[-1] < time.monotonic() - 3600]:
            del _attempts[k]
    tries = _attempts[key]
    while tries and tries[0] < time.monotonic() - seconds:
        tries.popleft()
    if len(tries) >= limit:
        raise AppError(429, "slow_down", "Too many tries. Wait a few minutes and try again.")
    if count:
        tries.append(time.monotonic())


Colour = Annotated[str, Field(pattern=r"^#[0-9A-Fa-f]{6}$")]


class Login(BaseModel):
    email: EmailStr
    password: str = Field(max_length=200)


class SignUp(Login):
    name: str = Field(min_length=2, max_length=80)
    password: str = Field(min_length=8, max_length=200)


def me_out(db, user: User) -> dict:
    clubs = db.execute(select(Club.id, Club.name, Club.colour, ClubMembership.role).join(
        ClubMembership, ClubMembership.club_id == Club.id).where(
        ClubMembership.user_id == user.id, ClubMembership.status == "active").order_by(Club.name))
    return {
        "id": user.id, "name": user.name, "email": user.email, "campus_role": user.campus_role,
        "institution": db.get(Institution, user.institution_id).name, "demo_mode": settings.demo_mode,
        "clubs": [dict(r._mapping) for r in clubs],
    }


@router.post("/auth/signup", status_code=201)
def sign_up(body: SignUp, db: DB, response: Response, request: Request):
    _throttle(f"signup:{request.client.host}")
    # One campus per deployment. Everyone starts as a student; faculty and admin roles are set by an admin.
    user = User(name=body.name.strip(), email=body.email.lower(), password_hash=hash_password(body.password),
                institution_id=db.scalar(select(Institution.id).order_by(Institution.id)))
    db.add(user)
    db.flush()
    token = start_session(db, user, response)
    db.commit()
    return {"token": token, "user": me_out(db, user)}


@router.post("/auth/login")
def login(body: Login, db: DB, response: Response, request: Request):
    # Only failures count, and per address, so nobody can lock someone else out.
    key = f"login:{request.client.host}:{body.email.lower()}"
    _throttle(key, count=False)
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if user is None or not verify_password(body.password, user.password_hash):
        _throttle(key)
        raise AppError(401, "wrong_login", "That email and password don't match.")
    token = start_session(db, user, response)
    db.commit()
    return {"token": token, "user": me_out(db, user)}


@router.get("/auth/demo-accounts")
def demo_accounts(db: DB):
    if not settings.demo_mode:
        return []
    from ..seed import DEMO_LOGINS

    found = {u.email: u for u in db.scalars(select(User).where(User.email.in_(DEMO_LOGINS)))}
    return [{"user_id": found[e].id, "name": found[e].name, "about": about}
            for e, about in DEMO_LOGINS.items() if e in found]


@router.post("/auth/demo/{user_id}")
def demo_login(user_id: int, db: DB, response: Response):
    from ..seed import DEMO_LOGINS

    user = db.get(User, user_id)
    if not settings.demo_mode or user is None or user.email not in DEMO_LOGINS:
        raise not_found("demo account")
    token = start_session(db, user, response)
    db.commit()
    return {"token": token, "user": me_out(db, user)}


@router.post("/auth/logout")
def logout(request: Request, response: Response, db: DB, authorization: Annotated[str | None, Header()] = None):
    if token := read_token(request, authorization):
        db.execute(delete(LoginSession).where(LoginSession.token_hash == token_hash(token)))
        db.commit()
    response.delete_cookie(COOKIE)
    return {"ok": True}


@router.get("/me")
def me(user: Me, db: DB):
    return me_out(db, user)


class Window(BaseModel):
    starts_at: datetime
    ends_at: datetime


class Profile(BaseModel):
    bio: str = Field("", max_length=500)
    interests: list[str] = Field([], max_length=20)
    opted_out: list[str] = Field([], max_length=20)
    shared_pool: bool = False
    max_hours: int = Field(8, ge=1, le=24)
    skill_ids: list[int] = Field([], max_length=50)
    availability: list[Window] = Field([], max_length=50)


def profile_out(user: User) -> dict:
    return {
        "bio": user.bio, "interests": user.interests, "opted_out": user.opted_out, "shared_pool": user.shared_pool,
        "max_hours": user.max_hours,
        "skills": [{"id": s.skill_id, "name": s.skill.name, "verified": bool(s.verified_by),
                    "needs_verification": s.skill.needs_verification} for s in user.skills],
        "availability": [{"starts_at": a.starts_at, "ends_at": a.ends_at}
                         for a in sorted(user.availability, key=lambda a: a.starts_at)],
    }


@router.get("/me/profile")
def my_profile(user: Me):
    return profile_out(user)


@router.put("/me/profile")
def save_profile(body: Profile, user: Me, db: DB):
    if any(w.ends_at <= w.starts_at for w in body.availability):
        raise invalid("Each free time has to end after it starts.")
    for name in ("bio", "interests", "opted_out", "shared_pool", "max_hours"):
        setattr(user, name, getattr(body, name))
    kept = {s.skill_id: s for s in user.skills}  # keep verification on skills that stay
    known = set(db.scalars(select(Skill.id).where(Skill.id.in_(body.skill_ids))))
    user.skills = [kept.get(i) or UserSkill(skill_id=i) for i in known]
    user.availability = [Availability(starts_at=w.starts_at, ends_at=w.ends_at) for w in body.availability]
    db.commit()
    db.refresh(user)
    return profile_out(user)


Handle = Annotated[str, Field(pattern=r"^[A-Za-z0-9._-]{0,60}$")]
Site = Literal["instagram", "x", "linkedin", "youtube"]


class Handles(BaseModel):
    handles: dict[Site, Handle]


@router.get("/me/handles")
def my_handles(user: Me):
    return user.handles


@router.put("/me/handles")
def save_handles(body: Handles, user: Me, db: DB):
    """Names only, no passwords or sign-ins: Cleo never posts for anyone."""
    user.handles = {k: v for k, v in body.handles.items() if v}
    db.commit()
    return user.handles


class Look(BaseModel):
    """An avatar, as choices from the drawing kit. Colours are checked, because they end up inside a drawing."""

    skin: Colour
    hair: Literal["curls", "bob", "short", "bun", "scarf", "puffs", "long", "spikes"]
    hc: Colour
    top: Colour
    legs: Colour
    glasses: bool = False
    extra: Literal["", "cap", "flower", "headphones", "shades", "party", "bandana"] = ""


@router.put("/me/look")
def save_look(body: Look, user: Me, db: DB):
    user.look = body.model_dump()
    db.commit()
    return {"look": user.look}


@router.delete("/me/look")
def forget_look(user: Me, db: DB):
    user.look = None
    db.commit()
    return {"look": None}


@router.get("/looks")
def looks(user: Me, db: DB):
    """Everyone who has changed their avatar. The rest are drawn from their id, so they don't need sending."""
    return {u: look for u, look in db.execute(select(User.id, User.look).where(
        User.institution_id == user.institution_id, User.look["skin"].is_not(None)))}


@router.get("/skills")
def skills(db: DB, _: Me):
    return [{"id": s.id, "name": s.name, "needs_verification": s.needs_verification}
            for s in db.scalars(select(Skill).order_by(Skill.name))]


@router.post("/users/{user_id}/skills/{skill_id}/verify")
def verify_skill(user_id: int, skill_id: int, user: Me, db: DB):
    """A lead of a club the person belongs to vouches for their training."""
    row = db.get(UserSkill, (user_id, skill_id))
    if row is None:
        raise not_found("skill")
    clubs = db.scalars(select(ClubMembership.club_id).where(
        ClubMembership.user_id == user_id, ClubMembership.status == "active"))
    if user_id == user.id or (user.campus_role != "admin"
                              and not any(RANK[club_role(db, user, c)] >= RANK["lead"] for c in clubs)):
        raise AppError(403, "forbidden", "A lead from one of their clubs has to verify this.")
    row.verified_by = user.id
    audit(db, "skill_verified", "user", user_id, f"{row.skill.name} verified", actor_id=user.id)
    db.commit()
    return {"ok": True}


@router.get("/users/search")
def search_users(q: str, user: Me, db: DB):
    """Names only. Emails stay private."""
    if len(q.strip()) < 2:
        return []
    like = "%" + re.sub(r"([%_\\])", r"\\\1", q.strip()) + "%"
    return [{"id": u.id, "name": u.name} for u in db.scalars(select(User).where(
        User.institution_id == user.institution_id, User.name.ilike(like)).order_by(User.name).limit(10))]


@router.put("/users/{user_id}/campus-role")
def set_campus_role(user_id: int, role: Literal["student", "faculty", "admin"], user: Me, db: DB):
    if user.campus_role != "admin":
        raise AppError(403, "forbidden", "Only a campus administrator can do that.")
    target = db.get(User, user_id)
    if target is None:
        raise not_found("person")
    audit(db, "campus_role_changed", "user", user_id, f"{target.campus_role} to {role}", actor_id=user.id)
    target.campus_role = role
    db.commit()
    return {"ok": True}


@router.get("/me/passport")
def my_passport(user: Me, db: DB):
    return passport(db, user)


@router.get("/passport/{user_id}/{code}")
def public_passport(user_id: int, code: str, db: DB):
    """A volunteer can share this link as proof. The code stops people guessing other passports."""
    user = db.get(User, user_id)
    if user is None or code != passport_code(user):
        raise not_found("passport")
    return passport(db, user) | {"attendance": None}  # missed shifts aren't for strangers


def passport_code(user: User) -> str:
    # Derived from the stored password hash, so it needs no extra secret and can't be guessed from an id.
    return token_hash(f"passport:{user.id}:{user.password_hash}")[:20]


def passport(db, user: User) -> dict:
    rows = db.execute(
        select(Task.title, Task.criticality, EventTeam.name.label("team"), Event.name.label("event"),
               Assignment.starts_at, Assignment.ends_at, Assignment.checked_in_at)
        .select_from(Assignment).join(Task, Task.id == Assignment.task_id).join(Event, Event.id == Task.event_id)
        .outerjoin(EventTeam, EventTeam.id == Task.team_id)
        .where(Assignment.user_id == user.id, Assignment.status == "completed").order_by(Assignment.starts_at.desc())
    ).all()
    return {
        "name": user.name, "code": passport_code(user), "user_id": user.id,
        "hours": round(sum((r.ends_at - r.starts_at).total_seconds() for r in rows) / 3600, 1),
        "events": len({r.event for r in rows}),
        "verified_skills": [s.skill.name for s in user.skills if s.verified_by],
        "certificates": [{"event": n, "kind": c.kind, "detail": c.detail, "hours": c.hours, "code": c.code, "issued_at": c.issued_at} for c, n in db.execute(select(Certificate, Event.name).join(Event, Event.id == Certificate.event_id).where(
            Certificate.user_id == user.id, Certificate.cancelled_at.is_(None)).order_by(Certificate.issued_at.desc()))],
        "posts": [{"title": p.title, "event": n, "responsibilities": p.responsibilities, "starts_at": at} for p, n, at in db.execute(select(EventPost, Event.name, Event.starts_at).join(Event, Event.id == EventPost.event_id).where(
            EventPost.user_id == user.id, Event.status.in_(("live", "wrap_up", "closed"))).order_by(Event.starts_at.desc()))],
        "attendance": {"came": len(rows), "all": len(rows) + db.scalar(select(func.count()).select_from(Assignment).where(Assignment.user_id == user.id, Assignment.status == "no_show"))},
        "work": [{**r._mapping, "checked_in": r.checked_in_at is not None} for r in rows],
    }


@router.get("/me/shifts")
def my_shifts(user: Me, db: DB):
    """Everything this person has been asked to do, soonest first."""
    rows = db.scalars(select(Assignment).join(Task).join(Event).where(
        Assignment.user_id == user.id, Assignment.status.in_(("offered", *ASSIGNMENT_ON)),
        Event.status.not_in(("closed", "cancelled"))).order_by(Assignment.starts_at)).all()
    return [shift_out(db, a) for a in rows if a.status != "offered" or (a.offer_expires_at or now()) > now()]


def shift_out(db, a: Assignment) -> dict:
    t, event = a.task, db.get(Event, a.task.event_id)
    return {
        "id": a.id, "status": a.status, "starts_at": a.starts_at, "ends_at": a.ends_at,
        "offer_expires_at": a.offer_expires_at, "checked_in_at": a.checked_in_at,
        "event": {"id": event.id, "name": event.name},
        "task": {"id": t.id, "title": t.title, "description": t.description, "status": t.status,
                 "version": t.version, "team": t.team.name if t.team else None, "criticality": t.criticality},
    }
