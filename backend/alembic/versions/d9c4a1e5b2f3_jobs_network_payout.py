"""jobs.network_payout — bench market v2 (owner spec v2)

Revision ID: d9c4a1e5b2f3
Revises: b6d2e8f4a1c7
Create Date: 2026-12-25

The payout timeline the manager MUST record when sharing a job with the bench
("payout kab milega") — freelancers see it next to the commission. Same
hand-written + defaulted pattern as weekly_pay so PostgreSQL and SQLite
upgrade alike and the CI parity step sees no drift; the upgrade checks before
adding, like weekly_pay does.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'd9c4a1e5b2f3'
down_revision = 'b6d2e8f4a1c7'
branch_labels = None
depends_on = None


def _has_network_payout() -> bool:
    return any(c['name'] == 'network_payout' for c in sa.inspect(op.get_bind()).get_columns('jobs'))


def upgrade() -> None:
    if _has_network_payout():
        return
    op.add_column('jobs', sa.Column('network_payout', sa.String(120), nullable=False, server_default=sa.text("''")))


def downgrade() -> None:
    if not _has_network_payout():
        return
    # batch mode: SQLite cannot DROP COLUMN with a plain ALTER
    with op.batch_alter_table('jobs', schema=None) as batch_op:
        batch_op.drop_column('network_payout')
