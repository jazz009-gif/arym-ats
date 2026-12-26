"""freelancer settings v181 — payout details + profile photo on the freelancer

Revision ID: e2b7c9d4f1a8
Revises: d9f5b1c7e3a4
Create Date: 2026-12-26

The freelancer's own Settings page ("freelancer me setting ka bhi option de
na bhai end me jaha wo apne payout ka details dale") needs somewhere to store
the payout account and the profile photo. payout_details is a JSON blob
(method / holder / account / notes) capped at 500 chars; photo is a resized
JPEG data URL (Text). Both are written ONLY by the freelancer through
POST /network/my-settings. Hand-written with server_default text() only —
the ALTER TABLE stays valid on a populated PostgreSQL table and CI parity
stays empty.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "e2b7c9d4f1a8"
down_revision = "d9f5b1c7e3a4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("freelancer_profiles", sa.Column("payout_details", sa.String(500), nullable=False, server_default=sa.text("''")))
    op.add_column("freelancer_profiles", sa.Column("photo", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("freelancer_profiles", "photo")
    op.drop_column("freelancer_profiles", "payout_details")
