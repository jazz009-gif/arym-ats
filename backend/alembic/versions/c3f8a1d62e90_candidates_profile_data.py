"""candidates.profile_data — pre-existing drift fix

Revision ID: c3f8a1d62e90
Revises: b7e2c9d41a60
Create Date: 2026-11-26

NOT part of the submission-workflow work. `Candidate.profile_data` was added
to models.py in commit 71dd86d (Phase-2 start) without a migration, so a
database built by `alembic upgrade head` (PostgreSQL in production, and the
CI parity step) never got the column, while every local dev database — built
with Base.metadata.create_all — did. This brings the migration chain back in
step with the model.

server_default keeps existing rows valid (the column is NOT NULL); alembic's
parity autogenerate does not compare server defaults, so it stays invisible.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'c3f8a1d62e90'
down_revision = 'b7e2c9d41a60'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        'candidates',
        sa.Column('profile_data', sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
    )


def downgrade() -> None:
    # batch mode: SQLite cannot DROP COLUMN with a plain ALTER
    with op.batch_alter_table('candidates', schema=None) as batch_op:
        batch_op.drop_column('profile_data')
