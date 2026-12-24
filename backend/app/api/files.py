"""Every download goes through here. A signed link lasts ten minutes, so the phone's browser can open it without signing in."""
from collections.abc import Callable
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Response

from ..core.errors import not_found
from ..core.security import DB, Me
from ..models import Document, User
from ..services.files import clean_name, make_token, read_token

router = APIRouter(prefix="/files", tags=["files"])
# Each maker checks this person may have the file, then returns its name, its type and how to make it.
Maker = Callable[[Any, User, int], tuple[str, str, Callable[[], bytes]]]
MAKERS: dict[str, Maker] = {}


def download(kind: str):
    def keep(f: Maker) -> Maker:
        MAKERS[kind] = f
        return f
    return keep


@router.post("/{kind}/{item}")
def get_link(kind: str, item: int, user: Me, db: DB):
    if kind not in MAKERS:
        raise not_found("file")
    name, _, _ = MAKERS[kind](db, user, item)
    return {"path": f"/files/open/{make_token(user, kind, item)}/{quote(clean_name(name))}"}


@router.get("/open/{token}/{name}")
def open_file(token: str, name: str, db: DB):
    user, kind, item = read_token(db, token)
    name, mime, make = MAKERS[kind](db, user, item)  # checked again: they may have left the team since
    return Response(make(), media_type=mime, headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(clean_name(name))}", "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'"})


OWNERS: dict[str, Callable[[Any, User, int], None]] = {}  # who may open files that belong to a letter, a bill and so on


@download("document")
def document(db, user: User, item: int):
    d = db.get(Document, item)
    if d is None or d.owner_type not in OWNERS:
        raise not_found("file")
    OWNERS[d.owner_type](db, user, d.owner_id)
    return d.name, d.mime, lambda: d.data
