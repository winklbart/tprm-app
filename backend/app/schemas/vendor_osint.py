from datetime import datetime

from pydantic import BaseModel


class OSINTResultRead(BaseModel):
    id: int
    vendor_id: int
    source: str
    status: str
    results: dict | None = None
    error: str | None = None
    scanned_at: datetime | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class OSINTSnapshotRead(BaseModel):
    id: int
    vendor_id: int
    overall_score: float | None = None
    summary: dict | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class OSINTRollup(BaseModel):
    vendor_id: int
    latest_snapshot: OSINTSnapshotRead | None = None
    results: list[OSINTResultRead] = []


class EnrichmentSuggestion(BaseModel):
    field: str
    value: str
    current_value: str | None = None
    is_empty: bool
    confidence: float | None = None
    source: str | None = None


class ApplyEnrichmentPayload(BaseModel):
    fields: dict[str, str]
    changed_by: str | None = None


class BulkScanResult(BaseModel):
    message: str
    vendor_ids: list[int]
    count: int
