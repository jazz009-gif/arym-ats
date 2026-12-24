"""freelancer market — slots, weekly range, profiles

Revision ID: d8e4a0b6c1f2
Revises: b6d2e8f4a1c7
Create Date: 2026-12-24

Hand-written to match models exactly (the CI parity autogenerate must come
back empty). The three added jobs columns carry server_default so the ALTER
TABLE stays valid on a populated PostgreSQL table; the models carry the
matching server_default so parity never drifts. The a0228d6 lesson applies:
no plain string literals for server defaults — sa.text() only.

v179 rewrite: the market_claims table is gone — the claim step was dropped
and a slot is now consumed by a freelancer's first submission (derived
state, nothing stored). The v179 payout/POC columns arrive in the chained
d9f5b1c7e3a4 revision.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "d8e4a0b6c1f2"
down_revision = "b6d2e8f4a1c7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("jobs", sa.Column("weekly_pay_min", sa.String(80), nullable=False, server_default=sa.text("''")))
    op.add_column("jobs", sa.Column("weekly_pay_max", sa.String(80), nullable=False, server_default=sa.text("''")))
    op.add_column("jobs", sa.Column("network_slots", sa.Integer(), nullable=False, server_default=sa.text("3")))
    op.create_table(
        "freelancer_profiles",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("organization_id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("agency_name", sa.String(200), nullable=False),
        sa.Column("verified", sa.Boolean(), nullable=False),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("payment_note", sa.String(200), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"]),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("organization_id", "user_id", name="uq_freelancer_profile"),
    )
    op.create_index("ix_freelancer_profiles_org_user", "freelancer_profiles", ["organization_id", "user_id"])


def downgrade() -> None:
    op.drop_index("ix_freelancer_profiles_org_user", table_name="freelancer_profiles")
    op.drop_table("freelancer_profiles")
    op.drop_column("jobs", "network_slots")
    op.drop_column("jobs", "weekly_pay_max")
    op.drop_column("jobs", "weekly_pay_min")
