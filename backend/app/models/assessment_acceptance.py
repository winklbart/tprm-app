# backend/app/models/assessment_acceptance.py
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class AssessmentAcceptance(Base):
    """Audit-trailed assessment acceptance evaluation result (pass | review | reject)."""

    __tablename__ = "assessment_acceptances"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    assessment_id: Mapped[int] = mapped_column(ForeignKey("assessments.id", ondelete="CASCADE"), nullable=False, index=True)
    result: Mapped[str] = mapped_column(String(20), nullable=False)  # pass | review | reject
    matched_rules: Mapped[list | None] = mapped_column(JSONB)  # ["rule_id_1", "rule_id_2"]
    evaluated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
