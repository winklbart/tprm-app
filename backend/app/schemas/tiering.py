# backend/app/schemas/tiering.py
from datetime import datetime
from pydantic import BaseModel, Field


class TieringRequest(BaseModel):
    """Request to re-evaluate vendor tier."""
    vendor_id: int
    asset_id: int | None = None
    determined_by: str = Field(default="api", description="Source of determination")
    notes: str | None = None


class TieringResponse(BaseModel):
    """Response with determined tier."""
    vendor_id: int
    tier: int = Field(ge=1, le=4)
    determined_by: str
    evaluated_at: datetime

    class Config:
        from_attributes = True
