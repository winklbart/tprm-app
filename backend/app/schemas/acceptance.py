# backend/app/schemas/acceptance.py
from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


class AcceptanceRequest(BaseModel):
    """Request to evaluate assessment acceptance."""
    assessment_id: int
    osint_score: float = Field(ge=0, le=100)
    kev_match: bool = False
    sanction_match: bool = False
    tier: int | None = Field(default=None, ge=1, le=4)


class AcceptanceResponse(BaseModel):
    """Response with acceptance evaluation result."""
    assessment_id: int
    result: Literal["pass", "review", "reject"]
    matched_rules: list[str] | None = None
    evaluated_at: datetime

    class Config:
        from_attributes = True
