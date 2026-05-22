"""Add tiering and acceptance tables.

Revision ID: 0008
Revises: 0007
Create Date: 2026-05-22
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008"
down_revision: Union[str, None] = "0007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # VendorTierAssignment table
    op.create_table(
        'vendor_tier_assignments',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('vendor_id', sa.Integer(), nullable=False),
        sa.Column('asset_id', sa.Integer(), nullable=True),
        sa.Column('tier', sa.Integer(), nullable=False),
        sa.Column('determined_by', sa.String(length=50), nullable=False),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('evaluated_at', sa.DateTime(), nullable=False),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(['vendor_id'], ['vendors.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['asset_id'], ['assets.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_vendor_tier_assignments_vendor_id'), 'vendor_tier_assignments', ['vendor_id'], unique=False)
    op.create_index(op.f('ix_vendor_tier_assignments_asset_id'), 'vendor_tier_assignments', ['asset_id'], unique=False)

    # AssessmentAcceptance table
    op.create_table(
        'assessment_acceptances',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('assessment_id', sa.Integer(), nullable=False),
        sa.Column('result', sa.String(length=20), nullable=False),
        sa.Column('matched_rules', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column('evaluated_at', sa.DateTime(), nullable=False),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(['assessment_id'], ['assessments.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_assessment_acceptances_assessment_id'), 'assessment_acceptances', ['assessment_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_assessment_acceptances_assessment_id'), table_name='assessment_acceptances')
    op.drop_table('assessment_acceptances')
    op.drop_index(op.f('ix_vendor_tier_assignments_asset_id'), table_name='vendor_tier_assignments')
    op.drop_index(op.f('ix_vendor_tier_assignments_vendor_id'), table_name='vendor_tier_assignments')
    op.drop_table('vendor_tier_assignments')
