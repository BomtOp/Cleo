"""Passwords and sessions. The website uses an httpOnly cookie; the phone app sends a bearer token.
Both carry the same random token, and only its hash is stored."""
import hashlib
import hmac
import os
import secrets
from datetime import timedelta
from typing import Annotated

from fastapi import Depends, Header, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..models import LoginSession, User
from .config import settings
from .db import get_db, now
from .errors import AppError

COOKIE = "cleo_session"


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    return f"{salt.hex()}:{_scrypt(password, salt).hex()}"


def verify_password(password: str, stored: str) -> bool:
    salt, _, digest = stored.partition(":")
    return hmac.compare_digest(_scrypt(password, bytes.fromhex(salt)).hex(), digest)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(db: Session, user: User, response: Response) -> str:
    token = secrets.token_urlsafe(32)
    db.execute(delete(LoginSession).where(LoginSession.expires_at < now()))
    db.add(LoginSession(
        token_hash=token_hash(token), user_id=user.id, expires_at=now() + timedelta(days=settings.session_days)
    ))
    response.set_cookie(
        COOKIE, token, max_age=settings.session_days * 86400,
        httponly=True, samesite="lax", secure=settings.cookie_secure,
    )
    return token


def read_token(request: Request, authorization: str | None) -> str | None:
    if authorization and authorization.startswith("Bearer "):
        return authorization.removeprefix("Bearer ")
    return request.cookies.get(COOKIE)


def optional_user(
    request: Request, db: Annotated[Session, Depends(get_db)], authorization: Annotated[str | None, Header()] = None
) -> User | None:
    token = read_token(request, authorization)
    if not token:
        return None
    return db.scalar(
        select(User).join(LoginSession, LoginSession.user_id == User.id)
        .where(LoginSession.token_hash == token_hash(token), LoginSession.expires_at > now())
    )


def current_user(user: Annotated[User | None, Depends(optional_user)]) -> User:
    if user is None:
        raise AppError(401, "signed_out", "Please sign in first.")
    return user


DB = Annotated[Session, Depends(get_db)]
Me = Annotated[User, Depends(current_user)]
MaybeMe = Annotated[User | None, Depends(optional_user)]
