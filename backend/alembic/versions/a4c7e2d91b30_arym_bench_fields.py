"""ARYM Bench (freelance recruiter network) — job sharing flags + bench
submission provenance.

Revision ID: a4c7e2d91b30
Revises: c3f8a1d62e90
Create Date: 2026-11-27

- jobs.network_visible / network_commission_pct: the manager's Network toggle
- submissions.source / split_pct / freelancer_id: bench submission provenance
  (the candidate ALWAYS stays in the agency org — the freelancer is only the
  source record, so tenant isolation never breaks)

batch_alter_table everywhere: SQLite (dev/CI) cannot ALTER-add a FK column in
one step; on PostgreSQL the batch renders as plain ALTERs.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'a4c7e2d91b30'
down_revision = 'c3f8a1d62e90'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('jobs', schema=None) as batch_op:
        batch_op.add_column(sa.Column('network_visible', sa.Boolean(), nullable=False, server_default=sa.false()))
        batch_op.add_column(sa.Column('network_commission_pct', sa.Numeric(5, 2), nullable=True))
    with op.batch_alter_table('submissions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('source', sa.String(length=40), nullable=False, server_default='internal'))
        batch_op.add_column(sa.Column('split_pct', sa.Numeric(5, 2), nullable=True))
        batch_op.add_column(sa.Column('freelancer_id', sa.String(length=36), nullable=True))
        batch_op.create_foreign_key('fk_submissions_freelancer', 'users', ['freelancer_id'], ['id'])


def downgrade() -> None:
    with op.batch_alter_table('submissions', schema=None) as batch_op:
        batch_op.drop_constraint('fk_submissions_freelancer', type_='foreignkey')
        batch_op.drop_column('freelancer_id')
        batch_op.drop_column('split_pct')
        batch_op.drop_column('source')
    with op.batch_alter_table('jobs', schema=None) as batch_op:
        batch_op.drop_column('network_commission_pct')
        batch_op.drop_column('network_visible')