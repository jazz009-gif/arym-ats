"""ARYM Bench (freelance recruiter network) — spec v1

Revision ID: e8f4a2b6c9d1
Revises: a4f9b2c3d7e1
Create Date: 2026-11-28

jobs.network_visible + jobs.network_commission — the manager shares an
unfilled job with the freelance bench; submissions.source +
submissions.split_pct — who created the row (agency default / freelancer)
and the recorded fee split. Hand-written and defaulted/nullable so the
upgrade is safe on PostgreSQL and SQLite alike — CI's parity step must see
no drift.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'e8f4a2b6c9d1'
down_revision = 'a4f9b2c3d7e1'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('jobs', sa.Column('network_visible', sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column('jobs', sa.Column('network_commission', sa.String(120), nullable=False, server_default=sa.text("''")))
    op.add_column('submissions', sa.Column('source', sa.String(40), nullable=False, server_default=sa.text("'agency'")))
    op.add_column('submissions', sa.Column('split_pct', sa.Numeric(5, 2), nullable=True))


def downgrade() -> None:
    # batch mode: SQLite cannot DROP COLUMN with a plain ALTER
    with op.batch_alter_table('submissions', schema=None) as batch_op:
        batch_op.drop_column('split_pct')
        batch_op.drop_column('source')
    with op.batch_alter_table('jobs', schema=None) as batch_op:
        batch_op.drop_column('network_commission')
        batch_op.drop_column('network_visible')
