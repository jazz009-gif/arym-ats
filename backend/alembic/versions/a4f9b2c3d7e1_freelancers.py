"""freelancers — the freelancer unit (external-recruiter bench pool)

Revision ID: a4f9b2c3d7e1
Revises: c3f8a1d62e90
Create Date: 2026-11-29

Hand-written to match models.Freelancer exactly (the CI parity autogenerate
must come back empty). server_default uses sa.text('CURRENT_TIMESTAMP') —
the a0228d6 lesson: a plain string literal breaks PostgreSQL DDL while
SQLite silently tolerates it.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "a4f9b2c3d7e1"
down_revision = "c3f8a1d62e90"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "freelancers",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("organization_id", sa.String(36), nullable=False),
        sa.Column("first_name", sa.String(100), nullable=False),
        sa.Column("last_name", sa.String(100), nullable=False),
        sa.Column("email", sa.String(255), nullable=False),
        sa.Column("phone", sa.String(40), nullable=False),
        sa.Column("discipline", sa.String(120), nullable=False),
        sa.Column("city", sa.String(120), nullable=False),
        sa.Column("state", sa.String(4), nullable=False),
        sa.Column("hourly_rate", sa.String(80), nullable=False),
        sa.Column("status", sa.String(40), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("created_by_id", sa.String(36), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"]),
        sa.ForeignKeyConstraint(["created_by_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_freelancers_organization_id", "freelancers", ["organization_id"])
    op.create_index("ix_freelancers_org_status", "freelancers", ["organization_id", "status"])


def downgrade() -> None:
    op.drop_index("ix_freelancers_org_status", table_name="freelancers")
    op.drop_index("ix_freelancers_organization_id", table_name="freelancers")
    op.drop_table("freelancers")
