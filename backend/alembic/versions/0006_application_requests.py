"""add application_requests and application_request_history tables

Revision ID: 0006
Revises: 0005
Create Date: 2026-05-21
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006"
down_revision: Union[str, None] = "0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_status_enum = postgresql.ENUM(
    "new", "vendor_check", "security_scan", "assessment", "review", "approved", "rejected",
    name="applicationrequeststatus",
)
_criticality_enum = postgresql.ENUM(
    "Low", "Medium", "High", "Critical",
    name="applicationrequestcriticality",
)


def upgrade() -> None:
    bind = op.get_bind()
    _status_enum.create(bind, checkfirst=True)
    _criticality_enum.create(bind, checkfirst=True)

    op.create_table(
        "application_requests",
        sa.Column("id", sa.Integer(), primary_key=True, index=True),
        sa.Column("title", sa.String(500), nullable=False),
        sa.Column("description", sa.Text()),
        sa.Column("requester_name", sa.String(255), nullable=False),
        sa.Column("requester_email", sa.String(255), nullable=False),
        sa.Column("business_justification", sa.Text()),
        sa.Column("servicenow_reference", sa.String(255)),
        sa.Column(
            "criticality",
            postgresql.ENUM("Low", "Medium", "High", "Critical", name="applicationrequestcriticality", create_type=False),
            nullable=False,
        ),
        sa.Column(
            "status",
            postgresql.ENUM("new", "vendor_check", "security_scan", "assessment", "review", "approved", "rejected", name="applicationrequeststatus", create_type=False),
            nullable=False,
            server_default="new",
        ),
        sa.Column("vendor_id", sa.Integer(), sa.ForeignKey("vendors.id", ondelete="SET NULL")),
        sa.Column("asset_id", sa.Integer(), sa.ForeignKey("assets.id", ondelete="SET NULL")),
        sa.Column("assigned_to", sa.String(255)),
        sa.Column("approver", sa.String(255)),
        sa.Column("approval_comment", sa.Text()),
        sa.Column("approved_at", sa.DateTime()),
        sa.Column("rejected_at", sa.DateTime()),
        sa.Column("last_status_changed_at", sa.DateTime()),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_application_requests_status", "application_requests", ["status"])
    op.create_index("ix_application_requests_vendor_id", "application_requests", ["vendor_id"])
    op.create_index("ix_application_requests_asset_id", "application_requests", ["asset_id"])

    op.create_table(
        "application_request_history",
        sa.Column("id", sa.Integer(), primary_key=True, index=True),
        sa.Column(
            "request_id",
            sa.Integer(),
            sa.ForeignKey("application_requests.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("from_status", sa.String(50)),
        sa.Column("to_status", sa.String(50), nullable=False),
        sa.Column("changed_by", sa.String(255), nullable=False),
        sa.Column("comment", sa.Text()),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_application_request_history_request_id", "application_request_history", ["request_id"])


def downgrade() -> None:
    op.drop_index("ix_application_request_history_request_id", table_name="application_request_history")
    op.drop_table("application_request_history")
    op.drop_index("ix_application_requests_asset_id", table_name="application_requests")
    op.drop_index("ix_application_requests_vendor_id", table_name="application_requests")
    op.drop_index("ix_application_requests_status", table_name="application_requests")
    op.drop_table("application_requests")
    bind = op.get_bind()
    _criticality_enum.drop(bind, checkfirst=True)
    _status_enum.drop(bind, checkfirst=True)
