"""photos, kit, bills, sponsors, guests, certificates

Revision ID: e9e4686e39a6
Revises: 2580173fe623
Create Date: 2026-12-24 02:28:10.068881

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'e9e4686e39a6'
down_revision: Union[str, Sequence[str], None] = '2580173fe623'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('stock_items',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('club_id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('unit', sa.String(), nullable=False),
    sa.Column('amount', sa.Integer(), nullable=False),
    sa.Column('low_at', sa.Integer(), nullable=False),
    sa.Column('location', sa.String(), nullable=False),
    sa.CheckConstraint('amount >= 0', name=op.f('ck_stock_items_amount')),
    sa.ForeignKeyConstraint(['club_id'], ['clubs.id'], name=op.f('fk_stock_items_club_id'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_stock_items')),
    sa.UniqueConstraint('club_id', 'name', name=op.f('uq_stock_items_club_id_name'))
    )
    op.create_index(op.f('ix_stock_items_club_id'), 'stock_items', ['club_id'], unique=False)
    op.create_table('albums',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('event_id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('category', sa.String(), nullable=False),
    sa.Column('note', sa.String(), nullable=False),
    sa.Column('is_public', sa.Boolean(), nullable=False),
    sa.Column('code', sa.String(), nullable=False),
    sa.Column('created_by', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['created_by'], ['users.id'], name=op.f('fk_albums_created_by'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['event_id'], ['events.id'], name=op.f('fk_albums_event_id'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_albums')),
    sa.UniqueConstraint('code', name=op.f('uq_albums_code'))
    )
    op.create_index(op.f('ix_albums_event_id'), 'albums', ['event_id'], unique=False)
    op.create_table('asset_logs',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('resource_id', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(), nullable=False),
    sa.Column('note', sa.String(), nullable=False),
    sa.Column('cost', sa.Integer(), nullable=False),
    sa.Column('event_id', sa.Integer(), nullable=True),
    sa.Column('by_id', sa.Integer(), nullable=True),
    sa.Column('at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint('cost >= 0', name=op.f('ck_asset_logs_cost')),
    sa.ForeignKeyConstraint(['by_id'], ['users.id'], name=op.f('fk_asset_logs_by_id'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['event_id'], ['events.id'], name=op.f('fk_asset_logs_event_id'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['resource_id'], ['resources.id'], name=op.f('fk_asset_logs_resource_id'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_asset_logs'))
    )
    op.create_index(op.f('ix_asset_logs_resource_id'), 'asset_logs', ['resource_id'], unique=False)
    op.create_table('certificates',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('event_id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(), nullable=False),
    sa.Column('detail', sa.String(), nullable=False),
    sa.Column('hours', sa.Double(), nullable=False),
    sa.Column('code', sa.String(), nullable=False),
    sa.Column('issued_by', sa.Integer(), nullable=True),
    sa.Column('issued_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('cancelled_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('cancelled_why', sa.String(), nullable=False),
    sa.ForeignKeyConstraint(['event_id'], ['events.id'], name=op.f('fk_certificates_event_id'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['issued_by'], ['users.id'], name=op.f('fk_certificates_issued_by'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_certificates_user_id'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_certificates')),
    sa.UniqueConstraint('code', name=op.f('uq_certificates_code'))
    )
    op.create_index(op.f('ix_certificates_event_id'), 'certificates', ['event_id'], unique=False)
    op.create_index(op.f('ix_certificates_user_id'), 'certificates', ['user_id'], unique=False)
    op.create_index('uq_certificates_one_each', 'certificates', ['event_id', 'user_id', 'kind'], unique=True)
    op.create_table('sponsor_packages',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('event_id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('amount', sa.Integer(), nullable=False),
    sa.Column('benefits', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('places', sa.Integer(), nullable=True),
    sa.CheckConstraint('amount >= 0', name=op.f('ck_sponsor_packages_amount')),
    sa.ForeignKeyConstraint(['event_id'], ['events.id'], name=op.f('fk_sponsor_packages_event_id'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_sponsor_packages')),
    sa.UniqueConstraint('event_id', 'name', name=op.f('uq_sponsor_packages_event_id_name'))
    )
    op.create_index(op.f('ix_sponsor_packages_event_id'), 'sponsor_packages', ['event_id'], unique=False)
    op.create_table('stock_moves',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('item_id', sa.Integer(), nullable=False),
    sa.Column('change', sa.Integer(), nullable=False),
    sa.Column('note', sa.String(), nullable=False),
    sa.Column('event_id', sa.Integer(), nullable=True),
    sa.Column('by_id', sa.Integer(), nullable=True),
    sa.Column('at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['by_id'], ['users.id'], name=op.f('fk_stock_moves_by_id'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['event_id'], ['events.id'], name=op.f('fk_stock_moves_event_id'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['item_id'], ['stock_items.id'], name=op.f('fk_stock_moves_item_id'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_stock_moves'))
    )
    op.create_index(op.f('ix_stock_moves_item_id'), 'stock_moves', ['item_id'], unique=False)
    op.create_table('guest_care',
    sa.Column('speaker_id', sa.Integer(), nullable=False),
    sa.Column('code', sa.String(), nullable=False),
    sa.Column('answer', sa.String(), nullable=False),
    sa.Column('invited_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('answered_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('email', sa.String(), nullable=False),
    sa.Column('phone', sa.String(), nullable=False),
    sa.Column('party', sa.Integer(), nullable=False),
    sa.Column('food', sa.String(), nullable=False),
    sa.Column('needs', sa.String(), nullable=False),
    sa.Column('protocol', sa.String(), nullable=False),
    sa.Column('stay', sa.String(), nullable=False),
    sa.Column('stay_from', sa.DateTime(timezone=True), nullable=True),
    sa.Column('stay_to', sa.DateTime(timezone=True), nullable=True),
    sa.Column('arrives_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('arrives_by', sa.String(), nullable=False),
    sa.Column('pickup', sa.String(), nullable=False),
    sa.Column('leaves_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('leaves_by', sa.String(), nullable=False),
    sa.Column('kit_given', sa.Boolean(), nullable=False),
    sa.Column('escort_id', sa.Integer(), nullable=True),
    sa.Column('stage', sa.String(), nullable=False),
    sa.Column('stage_at', sa.DateTime(timezone=True), nullable=True),
    sa.CheckConstraint("answer in ('not_asked','invited','yes','no')", name=op.f('ck_guest_care_answer')),
    sa.CheckConstraint("stage in ('expected','picked_up','here','left')", name=op.f('ck_guest_care_stage')),
    sa.ForeignKeyConstraint(['escort_id'], ['users.id'], name=op.f('fk_guest_care_escort_id'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['speaker_id'], ['speakers.id'], name=op.f('fk_guest_care_speaker_id'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('speaker_id', name=op.f('pk_guest_care')),
    sa.UniqueConstraint('code', name=op.f('uq_guest_care_code'))
    )
    op.create_index(op.f('ix_guest_care_escort_id'), 'guest_care', ['escort_id'], unique=False)
    op.create_table('expenses',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('event_id', sa.Integer(), nullable=False),
    sa.Column('team_id', sa.Integer(), nullable=True),
    sa.Column('line_id', sa.Integer(), nullable=True),
    sa.Column('what', sa.String(), nullable=False),
    sa.Column('amount', sa.Integer(), nullable=False),
    sa.Column('pay_back', sa.Boolean(), nullable=False),
    sa.Column('status', sa.String(), nullable=False),
    sa.Column('reason', sa.String(), nullable=False),
    sa.Column('by_id', sa.Integer(), nullable=False),
    sa.Column('decided_by', sa.Integer(), nullable=True),
    sa.Column('decided_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('paid_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('paid_note', sa.String(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("status in ('waiting','approved','rejected','paid')", name=op.f('ck_expenses_status')),
    sa.CheckConstraint('amount > 0', name=op.f('ck_expenses_amount')),
    sa.ForeignKeyConstraint(['by_id'], ['users.id'], name=op.f('fk_expenses_by_id'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['decided_by'], ['users.id'], name=op.f('fk_expenses_decided_by'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['event_id'], ['events.id'], name=op.f('fk_expenses_event_id'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['line_id'], ['budget_lines.id'], name=op.f('fk_expenses_line_id'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['team_id'], ['event_teams.id'], name=op.f('fk_expenses_team_id'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_expenses'))
    )
    op.create_index(op.f('ix_expenses_by_id'), 'expenses', ['by_id'], unique=False)
    op.create_index(op.f('ix_expenses_event_id'), 'expenses', ['event_id'], unique=False)
    op.create_table('sponsorships',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('event_id', sa.Integer(), nullable=False),
    sa.Column('contact_id', sa.Integer(), nullable=False),
    sa.Column('package_id', sa.Integer(), nullable=True),
    sa.Column('line_id', sa.Integer(), nullable=True),
    sa.Column('status', sa.String(), nullable=False),
    sa.Column('amount', sa.Integer(), nullable=False),
    sa.Column('paid', sa.Integer(), nullable=False),
    sa.Column('paid_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('logo', sa.String(), nullable=False),
    sa.Column('placement', sa.String(), nullable=False),
    sa.Column('link', sa.String(), nullable=False),
    sa.Column('show', sa.Boolean(), nullable=False),
    sa.Column('notes', sa.String(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("status in ('idea','proposed','agreed','declined')", name=op.f('ck_sponsorships_status')),
    sa.CheckConstraint('amount >= 0 and paid >= 0', name=op.f('ck_sponsorships_money')),
    sa.ForeignKeyConstraint(['contact_id'], ['contacts.id'], name=op.f('fk_sponsorships_contact_id')),
    sa.ForeignKeyConstraint(['event_id'], ['events.id'], name=op.f('fk_sponsorships_event_id'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['line_id'], ['budget_lines.id'], name=op.f('fk_sponsorships_line_id'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['package_id'], ['sponsor_packages.id'], name=op.f('fk_sponsorships_package_id'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_sponsorships')),
    sa.UniqueConstraint('event_id', 'contact_id', name=op.f('uq_sponsorships_event_id_contact_id'))
    )
    op.create_index(op.f('ix_sponsorships_event_id'), 'sponsorships', ['event_id'], unique=False)
    op.add_column('budget_lines', sa.Column('team_id', sa.Integer(), nullable=True))
    op.add_column('budget_lines', sa.Column('category', sa.String(), server_default='other', nullable=False))
    op.create_foreign_key(op.f('fk_budget_lines_team_id'), 'budget_lines', 'event_teams', ['team_id'], ['id'], ondelete='SET NULL')
    op.add_column('custody', sa.Column('event_id', sa.Integer(), nullable=True))
    op.add_column('custody', sa.Column('reminded_at', sa.DateTime(timezone=True), nullable=True))
    op.create_foreign_key(op.f('fk_custody_event_id'), 'custody', 'events', ['event_id'], ['id'], ondelete='SET NULL')
    op.add_column('event_teams', sa.Column('looks_after', sa.String(), server_default='', nullable=False))
    op.add_column('events', sa.Column('check_photos', sa.Boolean(), server_default='false', nullable=False))
    op.add_column('photos', sa.Column('album_id', sa.Integer(), nullable=True))
    op.add_column('photos', sa.Column('category', sa.String(), server_default='other', nullable=False))
    op.add_column('photos', sa.Column('state', sa.String(), server_default='approved', nullable=False))
    op.add_column('photos', sa.Column('featured', sa.Boolean(), server_default='false', nullable=False))
    op.add_column('photos', sa.Column('agreed', sa.Boolean(), server_default='false', nullable=False))
    op.add_column('photos', sa.Column('credit', sa.String(), server_default='', nullable=False))
    op.add_column('photos', sa.Column('clip', sa.LargeBinary(), nullable=True))
    op.add_column('photos', sa.Column('clip_type', sa.String(), server_default='', nullable=False))
    op.create_index(op.f('ix_photos_album_id'), 'photos', ['album_id'], unique=False)
    op.create_foreign_key(op.f('fk_photos_album_id'), 'photos', 'albums', ['album_id'], ['id'], ondelete='SET NULL')
    op.add_column('resources', sa.Column('condition', sa.String(), server_default='good', nullable=False))
    op.add_column('resources', sa.Column('serial', sa.String(), server_default='', nullable=False))
    op.add_column('resources', sa.Column('value', sa.Integer(), server_default='0', nullable=False))
    op.add_column('resources', sa.Column('check_every', sa.Integer(), server_default='0', nullable=False))
    op.add_column('resources', sa.Column('checked_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('sponsor_deliverables', sa.Column('proof', sa.String(), server_default='', nullable=False))
    op.execute("update resources set condition = 'damaged' where status <> 'ok'")


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('sponsor_deliverables', 'proof')
    op.drop_column('resources', 'checked_at')
    op.drop_column('resources', 'check_every')
    op.drop_column('resources', 'value')
    op.drop_column('resources', 'serial')
    op.drop_column('resources', 'condition')
    op.drop_constraint(op.f('fk_photos_album_id'), 'photos', type_='foreignkey')
    op.drop_index(op.f('ix_photos_album_id'), table_name='photos')
    op.drop_column('photos', 'clip_type')
    op.drop_column('photos', 'clip')
    op.drop_column('photos', 'credit')
    op.drop_column('photos', 'agreed')
    op.drop_column('photos', 'featured')
    op.drop_column('photos', 'state')
    op.drop_column('photos', 'category')
    op.drop_column('photos', 'album_id')
    op.drop_column('events', 'check_photos')
    op.drop_column('event_teams', 'looks_after')
    op.drop_constraint(op.f('fk_custody_event_id'), 'custody', type_='foreignkey')
    op.drop_column('custody', 'reminded_at')
    op.drop_column('custody', 'event_id')
    op.drop_constraint(op.f('fk_budget_lines_team_id'), 'budget_lines', type_='foreignkey')
    op.drop_column('budget_lines', 'category')
    op.drop_column('budget_lines', 'team_id')
    op.drop_index(op.f('ix_sponsorships_event_id'), table_name='sponsorships')
    op.drop_table('sponsorships')
    op.drop_index(op.f('ix_expenses_event_id'), table_name='expenses')
    op.drop_index(op.f('ix_expenses_by_id'), table_name='expenses')
    op.drop_table('expenses')
    op.drop_index(op.f('ix_guest_care_escort_id'), table_name='guest_care')
    op.drop_table('guest_care')
    op.drop_index(op.f('ix_stock_moves_item_id'), table_name='stock_moves')
    op.drop_table('stock_moves')
    op.drop_index(op.f('ix_sponsor_packages_event_id'), table_name='sponsor_packages')
    op.drop_table('sponsor_packages')
    op.drop_index('uq_certificates_one_each', table_name='certificates')
    op.drop_index(op.f('ix_certificates_user_id'), table_name='certificates')
    op.drop_index(op.f('ix_certificates_event_id'), table_name='certificates')
    op.drop_table('certificates')
    op.drop_index(op.f('ix_asset_logs_resource_id'), table_name='asset_logs')
    op.drop_table('asset_logs')
    op.drop_index(op.f('ix_albums_event_id'), table_name='albums')
    op.drop_table('albums')
    op.drop_index(op.f('ix_stock_items_club_id'), table_name='stock_items')
    op.drop_table('stock_items')
