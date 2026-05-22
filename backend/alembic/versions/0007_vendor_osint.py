"""vendor OSINT tables

Revision ID: 0007
Revises: 0006
Create Date: 2026-05-22
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007"
down_revision: Union[str, None] = "0006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "vendor_osint_results",
        sa.Column("id", sa.Integer, primary_key=True, index=True),
        sa.Column("vendor_id", sa.Integer, sa.ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source", sa.String(50), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("results", postgresql.JSONB),
        sa.Column("error", sa.Text),
        sa.Column("scanned_at", sa.DateTime),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("vendor_id", "source", name="uq_osint_vendor_source"),
    )
    op.create_index("ix_vendor_osint_results_vendor_id", "vendor_osint_results", ["vendor_id"])

    op.create_table(
        "vendor_osint_snapshots",
        sa.Column("id", sa.Integer, primary_key=True, index=True),
        sa.Column("vendor_id", sa.Integer, sa.ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False),
        sa.Column("overall_score", sa.Float),
        sa.Column("summary", postgresql.JSONB),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_vendor_osint_snapshots_vendor_id", "vendor_osint_snapshots", ["vendor_id"])


def downgrade() -> None:
    op.drop_table("vendor_osint_snapshots")
    op.drop_table("vendor_osint_results")
