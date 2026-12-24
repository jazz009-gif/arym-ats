"""jobs.weekly_pay — the column no migration ever created

Revision ID: b6d2e8f4a1c7
Revises: e8f4a2b6c9d1
Create Date: 2026-12-10

Base.metadata.create_all() (the tests, the old dev seed) always built this
column, so nothing noticed that the Alembic chain never did: a database built
by migrations alone — production PostgreSQL, or a fresh dev run — has no
jobs.weekly_pay and every job insert fails. Hand-written and defaulted so the
upgrade is safe on PostgreSQL and SQLite alike. Databases that were built by
create_all() and stamped later already carry the column, so the upgrade checks
before adding it.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'b6d2e8f4a1c7'
down_revision = 'e8f4a2b6c9d1'
branch_labels = None
depends_on = None


def _has_weekly_pay() -> bool:
    return any(c['name'] == 'weekly_pay' for c in sa.inspect(op.get_bind()).get_columns('jobs'))


def upgrade() -> None:
    if _has_weekly_pay():
        return
    op.add_column('jobs', sa.Column('weekly_pay', sa.String(80), nullable=False, server_default=sa.text("''")))


def downgrade() -> None:
    if not _has_weekly_pay():
        return
    # batch mode: SQLite cannot DROP COLUMN with a plain ALTER
    with op.batch_alter_table('jobs', schema=None) as batch_op:
        batch_op.drop_column('weekly_pay')
