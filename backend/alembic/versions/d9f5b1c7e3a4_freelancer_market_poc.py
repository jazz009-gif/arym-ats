"""freelancer market v179 — payout promise + point of contact on the job

Revision ID: d9f5b1c7e3a4
Revises: d8e4a0b6c1f2
Create Date: 2026-12-25

The expanded row a freelancer sees replaces the deal sheet with the Agency
Information + Point of Contact, so the share itself must carry them: the
payout promise ("payout kab milega") and the POC name/phone/email are all
mandatory inputs on the share dialog. Hand-written to match models exactly —
server_default text() only (the a0228d6 lesson), so the ALTER TABLE stays
valid on a populated PostgreSQL table and CI parity stays empty.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "d9f5b1c7e3a4"
down_revision = "d8e4a0b6c1f2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("jobs", sa.Column("market_payout", sa.String(120), nullable=False, server_default=sa.text("''")))
    op.add_column("jobs", sa.Column("market_poc_name", sa.String(120), nullable=False, server_default=sa.text("''")))
    op.add_column("jobs", sa.Column("market_poc_phone", sa.String(40), nullable=False, server_default=sa.text("''")))
    op.add_column("jobs", sa.Column("market_poc_email", sa.String(255), nullable=False, server_default=sa.text("''")))


def downgrade() -> None:
    op.drop_column("jobs", "market_poc_email")
    op.drop_column("jobs", "market_poc_phone")
    op.drop_column("jobs", "market_poc_name")
    op.drop_column("jobs", "market_payout")
