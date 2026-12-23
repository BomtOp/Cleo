"""Send the same Idempotency-Key twice and the second request returns the first one's answer.

The key row is inserted in the same transaction as the work. A duplicate arriving mid-flight
waits on that row's primary key, then reads the finished answer.
"""
from collections.abc import Callable
from typing import Annotated

from fastapi import Header
from fastapi.encoders import jsonable_encoder
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from ..models import IdempotencyKey, User

Key = Annotated[str | None, Header(alias="Idempotency-Key", max_length=100)]


def once(db: Session, user: User, key: str | None, work: Callable[[], dict]) -> dict:
    if not key:
        result = work()
        db.commit()
        return result
    claimed = db.execute(
        insert(IdempotencyKey).values(user_id=user.id, key=key).on_conflict_do_nothing().returning(IdempotencyKey.key)
    ).scalar()
    if claimed is None:
        return db.get(IdempotencyKey, (user.id, key)).response
    result = jsonable_encoder(work())
    db.get(IdempotencyKey, (user.id, key)).response = result
    db.commit()
    return result
