# backend/app/schemas/application_request.py
from datetime import datetime

from pydantic import BaseModel, EmailStr

from app.schemas.asset import AssetRead
from app.schemas.security import ScanResultRead
from app.schemas.vendor import VendorRead

VALID_STATUSES = frozenset(["new", "vendor_check", "security_scan", "assessment", "review", "approved", "rejected"])
VALID_CRITICALITIES = frozenset(["Low", "Medium", "High", "Critical"])


class HistoryRead(BaseModel):
    id: int
    request_id: int
    from_status: str | None
    to_status: str
    changed_by: str
    comment: str | None
    created_at: datetime

    model_config = {"from_attributes": True}


class ApplicationRequestCreate(BaseModel):
    title: str
    description: str | None = None
    requester_name: str
    requester_email: EmailStr
    business_justification: str | None = None
    servicenow_reference: str | None = None
    criticality: str
    vendor_id: int | None = None
    asset_id: int | None = None
    assigned_to: str | None = None
    auto_scan: bool = True


class ApplicationRequestUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    requester_name: str | None = None
    requester_email: str | None = None
    business_justification: str | None = None
    servicenow_reference: str | None = None
    criticality: str | None = None
    vendor_id: int | None = None
    asset_id: int | None = None
    assigned_to: str | None = None
    approver: str | None = None


class StatusChangePayload(BaseModel):
    to_status: str
    changed_by: str
    comment: str | None = None


class ApprovePayload(BaseModel):
    approver: str
    changed_by: str
    comment: str | None = None


class RejectPayload(BaseModel):
    reason: str
    changed_by: str


class ApplicationRequestRead(BaseModel):
    id: int
    title: str
    description: str | None
    requester_name: str
    requester_email: EmailStr
    business_justification: str | None
    servicenow_reference: str | None
    criticality: str
    status: str
    vendor_id: int | None
    asset_id: int | None
    assigned_to: str | None
    approver: str | None
    approval_comment: str | None
    approved_at: datetime | None
    rejected_at: datetime | None
    last_status_changed_at: datetime | None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class ApplicationRequestDetail(ApplicationRequestRead):
    vendor: VendorRead | None = None
    asset: AssetRead | None = None
    history: list[HistoryRead] = []
    scan_results: list[ScanResultRead] = []
