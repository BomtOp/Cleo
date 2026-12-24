"""walk_ins

Revision ID: b7c2a94d1e60
Revises: 386f263b087c
Create Date: 2026-12-24 05:40:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b7c2a94d1e60"
down_revision: Union[str, Sequence[str], None] = "386f263b087c"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("events", sa.Column("walk_ins", sa.Integer(), server_default="0", nullable=False))
    # The first version gave each walk-in a ticket in the organiser's own name. Keep the count, drop the wrong ticket.
    op.execute("UPDATE events SET walk_ins = (SELECT count(*) FROM registrations r WHERE r.event_id = events.id AND r.ticket_code LIKE 'WALK-%')")
    op.execute("DELETE FROM registrations WHERE ticket_code LIKE 'WALK-%'")


def downgrade() -> None:
    op.drop_column("events", "walk_ins")
