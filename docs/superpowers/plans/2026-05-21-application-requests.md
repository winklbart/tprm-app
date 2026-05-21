# Application Request Workflow — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a full New Application Request intake workflow — database tables, 9 REST endpoints, and three frontend pages (Kanban board, 4-step wizard, request detail) — as a new top-level module.

**Architecture:** Single Alembic migration creates two new tables and two PostgreSQL enum types. A new FastAPI router (`/api/v1/application-requests`) handles all endpoints. A thin scan wrapper service calls the existing `run_full_scan` orchestrator and advances request status after the scan completes. Three Next.js pages consume the API; the Kanban groups requests client-side from a single list call.

**Tech Stack:** FastAPI + SQLAlchemy 2.0 (backend), Alembic (migration), Pydantic v2 (schemas), Next.js 14 App Router + TypeScript + Tailwind (frontend), existing shadcn/ui primitives, existing `SecurityIntelPanel` component (modified to accept optional `onScan` override).

**Spec:** `docs/superpowers/specs/2026-05-21-application-requests-design.md`

---

## File Map

| File | Action | Responsibility |
|---|---|---|
| `backend/alembic/versions/0006_application_requests.py` | Create | Migration: 2 enums + 2 tables |
| `backend/app/models/application_request.py` | Create | SQLAlchemy ORM models |
| `backend/app/models/__init__.py` | Modify | Export new models |
| `backend/app/schemas/application_request.py` | Create | All Pydantic request/response schemas |
| `backend/app/services/request_scan.py` | Create | Scan wrapper that updates request status |
| `backend/app/api/v1/application_requests.py` | Create | 9 REST endpoints |
| `backend/app/main.py` | Modify | Register new router |
| `frontend/lib/types.ts` | Modify | Add `ApplicationRequest`, `RequestHistory`, `ApplicationRequestDetail` |
| `frontend/lib/api.ts` | Modify | Add 9 API functions + `ApplicationRequestFilters` |
| `frontend/components/Sidebar.tsx` | Modify | Add "Requests" nav item with action-needed badge |
| `frontend/components/SecurityIntelPanel.tsx` | Modify | Add optional `onScan?: () => Promise<void>` prop |
| `frontend/app/requests/page.tsx` | Create | Kanban board |
| `frontend/app/requests/new/page.tsx` | Create | 4-step wizard |
| `frontend/app/requests/[id]/page.tsx` | Create | Request detail page |
| `agent_handoff_guide.md` | Modify | Update Build Status + Known Issues |

---

## Task 1: Alembic Migration

**Files:**
- Create: `backend/alembic/versions/0006_application_requests.py`

- [ ] **Step 1: Create the migration file**

```python
# backend/alembic/versions/0006_application_requests.py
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
        sa.Column("id", sa.Integer(), primary_key=True),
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
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "request_id",
            sa.Integer(),
            sa.ForeignKey("application_requests.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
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
```

- [ ] **Step 2: Run the migration inside the backend container**

```bash
docker compose exec backend alembic upgrade head
```

Expected output ends with: `Running upgrade 0005 -> 0006, add application_requests and application_request_history tables`

- [ ] **Step 3: Verify tables exist**

```bash
docker compose exec postgres psql -U tprm -d tprm -c "\dt application*"
```

Expected: two rows — `application_request_history` and `application_requests`.

- [ ] **Step 4: Commit**

```bash
git add backend/alembic/versions/0006_application_requests.py
git commit -m "feat: migration 0006 — application_requests + application_request_history tables"
```

---

## Task 2: SQLAlchemy Models

**Files:**
- Create: `backend/app/models/application_request.py`
- Modify: `backend/app/models/__init__.py`

- [ ] **Step 1: Create the models file**

```python
# backend/app/models/application_request.py
from datetime import datetime

from sqlalchemy import DateTime, Enum, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base

_status_type = Enum(
    "new", "vendor_check", "security_scan", "assessment", "review", "approved", "rejected",
    name="applicationrequeststatus",
)
_criticality_type = Enum(
    "Low", "Medium", "High", "Critical",
    name="applicationrequestcriticality",
)


class ApplicationRequest(Base):
    __tablename__ = "application_requests"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    requester_name: Mapped[str] = mapped_column(String(255), nullable=False)
    requester_email: Mapped[str] = mapped_column(String(255), nullable=False)
    business_justification: Mapped[str | None] = mapped_column(Text)
    servicenow_reference: Mapped[str | None] = mapped_column(String(255))
    criticality: Mapped[str] = mapped_column(_criticality_type, nullable=False)
    status: Mapped[str] = mapped_column(_status_type, nullable=False, default="new")
    vendor_id: Mapped[int | None] = mapped_column(ForeignKey("vendors.id", ondelete="SET NULL"), index=True)
    asset_id: Mapped[int | None] = mapped_column(ForeignKey("assets.id", ondelete="SET NULL"), index=True)
    assigned_to: Mapped[str | None] = mapped_column(String(255))
    approver: Mapped[str | None] = mapped_column(String(255))
    approval_comment: Mapped[str | None] = mapped_column(Text)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime)
    rejected_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_status_changed_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class ApplicationRequestHistory(Base):
    __tablename__ = "application_request_history"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    request_id: Mapped[int] = mapped_column(ForeignKey("application_requests.id", ondelete="CASCADE"), nullable=False, index=True)
    from_status: Mapped[str | None] = mapped_column(String(50))
    to_status: Mapped[str] = mapped_column(String(50), nullable=False)
    changed_by: Mapped[str] = mapped_column(String(255), nullable=False)
    comment: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
```

- [ ] **Step 2: Export from `__init__.py`**

Replace the full content of `backend/app/models/__init__.py`:

```python
from app.models.application_request import ApplicationRequest, ApplicationRequestHistory
from app.models.assessment import Assessment
from app.models.assessment_template import AssessmentTemplate, AssessmentTemplateQuestion
from app.models.asset import Asset
from app.models.audit_log import AuditLog
from app.models.finding import Finding
from app.models.risk import Risk
from app.models.vendor import Vendor

__all__ = [
    "ApplicationRequest",
    "ApplicationRequestHistory",
    "Vendor",
    "Asset",
    "Assessment",
    "AssessmentTemplate",
    "AssessmentTemplateQuestion",
    "Risk",
    "Finding",
    "AuditLog",
]
```

- [ ] **Step 3: Verify the backend container starts without import errors**

```bash
docker compose restart backend
docker compose logs backend --tail=20
```

Expected: `Application startup complete.` with no ImportError.

- [ ] **Step 4: Commit**

```bash
git add backend/app/models/application_request.py backend/app/models/__init__.py
git commit -m "feat: ApplicationRequest and ApplicationRequestHistory SQLAlchemy models"
```

---

## Task 3: Pydantic Schemas

**Files:**
- Create: `backend/app/schemas/application_request.py`

- [ ] **Step 1: Create the schemas file**

```python
# backend/app/schemas/application_request.py
from datetime import datetime

from pydantic import BaseModel

from app.schemas.asset import AssetRead
from app.schemas.security import ScanResultRead
from app.schemas.vendor import VendorRead

VALID_STATUSES = ["new", "vendor_check", "security_scan", "assessment", "review", "approved", "rejected"]
VALID_CRITICALITIES = ["Low", "Medium", "High", "Critical"]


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
    requester_email: str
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
    requester_email: str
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
```

- [ ] **Step 2: Verify import is clean**

```bash
docker compose exec backend python -c "from app.schemas.application_request import ApplicationRequestDetail; print('OK')"
```

Expected output: `OK`

- [ ] **Step 3: Commit**

```bash
git add backend/app/schemas/application_request.py
git commit -m "feat: Pydantic schemas for application requests"
```

---

## Task 4: Scan Wrapper Service

**Files:**
- Create: `backend/app/services/request_scan.py`

- [ ] **Step 1: Create the service file**

```python
# backend/app/services/request_scan.py
"""Wraps run_full_scan for use in the application-request context.

After the underlying asset scan completes, advances the request status
from security_scan → assessment and logs a history entry.
"""
from datetime import datetime

from app.core.database import SessionLocal
from app.models.application_request import ApplicationRequest, ApplicationRequestHistory
from app.services.security_intel.orchestrator import run_full_scan


def run_request_scan(asset_id: int, request_id: int) -> None:
    """Background task entry point. Creates its own DB session, matching orchestrator pattern."""
    run_full_scan(asset_id)

    db = SessionLocal()
    try:
        req = db.get(ApplicationRequest, request_id)
        if req and req.status == "security_scan":
            req.status = "assessment"
            req.last_status_changed_at = datetime.utcnow()
            req.updated_at = datetime.utcnow()
            history = ApplicationRequestHistory(
                request_id=request_id,
                from_status="security_scan",
                to_status="assessment",
                changed_by="system",
                comment="Security scan completed automatically",
            )
            db.add(history)
            db.commit()
    finally:
        db.close()
```

- [ ] **Step 2: Verify import**

```bash
docker compose exec backend python -c "from app.services.request_scan import run_request_scan; print('OK')"
```

Expected output: `OK`

- [ ] **Step 3: Commit**

```bash
git add backend/app/services/request_scan.py
git commit -m "feat: run_request_scan wrapper — triggers asset scan and advances request status"
```

---

## Task 5: API Router

**Files:**
- Create: `backend/app/api/v1/application_requests.py`

- [ ] **Step 1: Create the router file**

```python
# backend/app/api/v1/application_requests.py
from datetime import datetime

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.application_request import ApplicationRequest, ApplicationRequestHistory
from app.models.asset import Asset
from app.models.security import SecurityScanResult
from app.models.vendor import Vendor
from app.schemas.application_request import (
    ApprovePayload,
    ApplicationRequestCreate,
    ApplicationRequestDetail,
    ApplicationRequestRead,
    ApplicationRequestUpdate,
    HistoryRead,
    RejectPayload,
    StatusChangePayload,
    VALID_STATUSES,
    VALID_CRITICALITIES,
)
from app.schemas.asset import AssetRead
from app.schemas.common import PaginatedResponse
from app.schemas.security import ScanResultRead
from app.schemas.vendor import VendorRead
from app.services.security_intel.orchestrator import SOURCES, create_pending_results

router = APIRouter(prefix="/application-requests", tags=["application-requests"])


def _log_history(
    db: Session,
    request_id: int,
    from_status: str | None,
    to_status: str,
    changed_by: str,
    comment: str | None = None,
) -> None:
    db.add(ApplicationRequestHistory(
        request_id=request_id,
        from_status=from_status,
        to_status=to_status,
        changed_by=changed_by,
        comment=comment,
    ))


def _build_detail(
    req: ApplicationRequest,
    db: Session,
) -> ApplicationRequestDetail:
    vendor = db.get(Vendor, req.vendor_id) if req.vendor_id else None
    asset = db.get(Asset, req.asset_id) if req.asset_id else None
    history = (
        db.query(ApplicationRequestHistory)
        .filter(ApplicationRequestHistory.request_id == req.id)
        .order_by(ApplicationRequestHistory.created_at.desc())
        .all()
    )
    scan_results = (
        db.query(SecurityScanResult)
        .filter(SecurityScanResult.asset_id == req.asset_id)
        .all()
        if req.asset_id
        else []
    )
    return ApplicationRequestDetail(
        **ApplicationRequestRead.model_validate(req).model_dump(),
        vendor=VendorRead.model_validate(vendor) if vendor else None,
        asset=AssetRead.model_validate(asset) if asset else None,
        history=[HistoryRead.model_validate(h) for h in history],
        scan_results=[ScanResultRead.model_validate(sr) for sr in scan_results],
    )


@router.get("", response_model=PaginatedResponse[ApplicationRequestRead])
def list_requests(
    search: str | None = Query(None),
    status: str | None = Query(None),
    criticality: str | None = Query(None),
    assigned_to: str | None = Query(None),
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    if status and status not in VALID_STATUSES:
        raise HTTPException(status_code=422, detail=f"Invalid status: {status}")
    if criticality and criticality not in VALID_CRITICALITIES:
        raise HTTPException(status_code=422, detail=f"Invalid criticality: {criticality}")

    q = db.query(ApplicationRequest)
    if search:
        q = q.filter(or_(
            ApplicationRequest.title.ilike(f"%{search}%"),
            ApplicationRequest.requester_name.ilike(f"%{search}%"),
            ApplicationRequest.requester_email.ilike(f"%{search}%"),
        ))
    if status:
        q = q.filter(ApplicationRequest.status == status)
    if criticality:
        q = q.filter(ApplicationRequest.criticality == criticality)
    if assigned_to:
        q = q.filter(ApplicationRequest.assigned_to.ilike(f"%{assigned_to}%"))

    total = q.count()
    items = q.order_by(ApplicationRequest.created_at.desc()).offset(offset).limit(limit).all()
    return PaginatedResponse(items=items, total=total, limit=limit, offset=offset)


@router.get("/{request_id}", response_model=ApplicationRequestDetail)
def get_request(request_id: int, db: Session = Depends(get_db)):
    req = db.get(ApplicationRequest, request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Application request not found")
    return _build_detail(req, db)


@router.post("", response_model=ApplicationRequestRead, status_code=201)
def create_request(
    payload: ApplicationRequestCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    if payload.criticality not in VALID_CRITICALITIES:
        raise HTTPException(status_code=422, detail=f"Invalid criticality: {payload.criticality}")

    auto_scan = payload.auto_scan
    data = payload.model_dump(exclude={"auto_scan"})
    should_auto_scan = auto_scan and bool(data.get("vendor_id")) and bool(data.get("asset_id"))

    if should_auto_scan:
        data["status"] = "security_scan"
        data["last_status_changed_at"] = datetime.utcnow()
    else:
        data["status"] = "new"

    req = ApplicationRequest(**data)
    db.add(req)
    db.flush()

    _log_history(db, req.id, None, "new", "system")
    if should_auto_scan:
        _log_history(db, req.id, "new", "security_scan", "system", "Auto-scan triggered on creation")
        create_pending_results(db, req.asset_id)

    db.commit()
    db.refresh(req)

    if should_auto_scan:
        from app.services.request_scan import run_request_scan

        async def _bg() -> None:
            await run_in_threadpool(run_request_scan, req.asset_id, req.id)

        background_tasks.add_task(_bg)

    return req


@router.put("/{request_id}", response_model=ApplicationRequestRead)
def update_request(
    request_id: int,
    payload: ApplicationRequestUpdate,
    db: Session = Depends(get_db),
):
    req = db.get(ApplicationRequest, request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Application request not found")

    updates = {k: v for k, v in payload.model_dump().items() if v is not None}
    for k, v in updates.items():
        setattr(req, k, v)
    req.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(req)
    return req


@router.put("/{request_id}/status", response_model=ApplicationRequestRead)
def change_status(
    request_id: int,
    payload: StatusChangePayload,
    db: Session = Depends(get_db),
):
    req = db.get(ApplicationRequest, request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Application request not found")
    if payload.to_status not in VALID_STATUSES:
        raise HTTPException(status_code=422, detail=f"Invalid status: {payload.to_status}")

    old_status = req.status
    req.status = payload.to_status
    req.last_status_changed_at = datetime.utcnow()
    req.updated_at = datetime.utcnow()
    _log_history(db, req.id, old_status, payload.to_status, payload.changed_by, payload.comment)
    db.commit()
    db.refresh(req)
    return req


@router.post("/{request_id}/approve", response_model=ApplicationRequestRead)
def approve_request(
    request_id: int,
    payload: ApprovePayload,
    db: Session = Depends(get_db),
):
    req = db.get(ApplicationRequest, request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Application request not found")

    old_status = req.status
    req.status = "approved"
    req.approver = payload.approver
    req.approval_comment = payload.comment
    req.approved_at = datetime.utcnow()
    req.last_status_changed_at = datetime.utcnow()
    req.updated_at = datetime.utcnow()
    _log_history(db, req.id, old_status, "approved", payload.changed_by, payload.comment)
    db.commit()
    db.refresh(req)
    return req


@router.post("/{request_id}/reject", response_model=ApplicationRequestRead)
def reject_request(
    request_id: int,
    payload: RejectPayload,
    db: Session = Depends(get_db),
):
    req = db.get(ApplicationRequest, request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Application request not found")

    old_status = req.status
    req.status = "rejected"
    req.approval_comment = payload.reason
    req.rejected_at = datetime.utcnow()
    req.last_status_changed_at = datetime.utcnow()
    req.updated_at = datetime.utcnow()
    _log_history(db, req.id, old_status, "rejected", payload.changed_by, payload.reason)
    db.commit()
    db.refresh(req)
    return req


@router.post("/{request_id}/rescan", status_code=202)
def rescan_request(
    request_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    req = db.get(ApplicationRequest, request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Application request not found")
    if not req.asset_id:
        raise HTTPException(status_code=422, detail="Request has no linked asset to scan")

    create_pending_results(db, req.asset_id)

    from app.services.request_scan import run_request_scan

    async def _bg() -> None:
        await run_in_threadpool(run_request_scan, req.asset_id, req.id)

    background_tasks.add_task(_bg)
    return {"message": "Rescan started", "asset_id": req.asset_id, "request_id": request_id, "sources": SOURCES}


@router.get("/{request_id}/history", response_model=list[HistoryRead])
def get_history(request_id: int, db: Session = Depends(get_db)):
    req = db.get(ApplicationRequest, request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Application request not found")
    return (
        db.query(ApplicationRequestHistory)
        .filter(ApplicationRequestHistory.request_id == request_id)
        .order_by(ApplicationRequestHistory.created_at.desc())
        .all()
    )
```

- [ ] **Step 2: Commit**

```bash
git add backend/app/api/v1/application_requests.py
git commit -m "feat: application-requests API router with 9 endpoints"
```

---

## Task 6: Register Router + Verify Backend

**Files:**
- Modify: `backend/app/main.py`

- [ ] **Step 1: Add the import and `include_router` call to `main.py`**

Add this import after the existing router imports:
```python
from app.api.v1.application_requests import router as application_requests_router
```

Add this line after the last `app.include_router(...)` call:
```python
app.include_router(application_requests_router, prefix="/api/v1")
```

The full modified `main.py`:
```python
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.v1.application_requests import router as application_requests_router
from app.api.v1.assessment_templates import router as assessment_templates_router
from app.api.v1.assessments import public_router as assessments_public_router
from app.api.v1.assessments import router as assessments_router
from app.api.v1.assets import router as assets_router
from app.api.v1.audit_logs import router as audit_logs_router
from app.api.v1.dashboard import router as dashboard_router
from app.api.v1.health import router as health_router
from app.api.v1.notifications import router as notifications_router
from app.api.v1.risks import router as risks_router
from app.api.v1.security import router as security_router
from app.api.v1.vendors import router as vendors_router
from app.core.database import engine


@asynccontextmanager
async def lifespan(app: FastAPI):
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    yield


app = FastAPI(title="TPRM Hub API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health_router, prefix="/api/v1")
app.include_router(vendors_router, prefix="/api/v1")
app.include_router(assets_router, prefix="/api/v1")
app.include_router(risks_router, prefix="/api/v1")
app.include_router(assessments_router, prefix="/api/v1")
app.include_router(assessments_public_router, prefix="/api/v1")
app.include_router(assessment_templates_router, prefix="/api/v1")
app.include_router(security_router, prefix="/api/v1")
app.include_router(dashboard_router, prefix="/api/v1")
app.include_router(audit_logs_router, prefix="/api/v1")
app.include_router(notifications_router, prefix="/api/v1")
app.include_router(application_requests_router, prefix="/api/v1")
```

- [ ] **Step 2: Restart backend and smoke-test the new endpoints**

```bash
docker compose restart backend
```

Then verify the endpoint is registered (from host machine):
```bash
curl -s http://localhost:8000/api/v1/application-requests | python -m json.tool
```

Expected: `{"items": [], "total": 0, "limit": 25, "offset": 0}`

- [ ] **Step 3: Test create, status change, approve**

```bash
# Create a request
curl -s -X POST http://localhost:8000/api/v1/application-requests \
  -H "Content-Type: application/json" \
  -d '{"title":"Test App","requester_name":"Alice","requester_email":"alice@example.com","criticality":"Medium","auto_scan":false}' \
  | python -m json.tool
```

Expected: JSON with `"id": 1, "status": "new"`.

```bash
# Advance status
curl -s -X PUT http://localhost:8000/api/v1/application-requests/1/status \
  -H "Content-Type: application/json" \
  -d '{"to_status":"vendor_check","changed_by":"Alice"}' \
  | python -m json.tool
```

Expected: JSON with `"status": "vendor_check"`.

```bash
# Check history
curl -s http://localhost:8000/api/v1/application-requests/1/history | python -m json.tool
```

Expected: array with 2 entries (None→new, new→vendor_check).

- [ ] **Step 4: Commit**

```bash
git add backend/app/main.py
git commit -m "feat: register application-requests router in main.py"
```

---

## Task 7: Frontend Types + API Functions

**Files:**
- Modify: `frontend/lib/types.ts`
- Modify: `frontend/lib/api.ts`

- [ ] **Step 1: Append new types to `frontend/lib/types.ts`**

Add at the end of the file:

```typescript
// --- Application Requests ---

export type RequestStatus =
  | "new"
  | "vendor_check"
  | "security_scan"
  | "assessment"
  | "review"
  | "approved"
  | "rejected";

export type RequestCriticality = "Low" | "Medium" | "High" | "Critical";

export interface ApplicationRequest {
  id: number;
  title: string;
  description: string | null;
  requester_name: string;
  requester_email: string;
  business_justification: string | null;
  servicenow_reference: string | null;
  criticality: RequestCriticality;
  status: RequestStatus;
  vendor_id: number | null;
  asset_id: number | null;
  assigned_to: string | null;
  approver: string | null;
  approval_comment: string | null;
  approved_at: string | null;
  rejected_at: string | null;
  last_status_changed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RequestHistory {
  id: number;
  request_id: number;
  from_status: string | null;
  to_status: string;
  changed_by: string;
  comment: string | null;
  created_at: string;
}

export interface ApplicationRequestDetail extends ApplicationRequest {
  vendor: Vendor | null;
  asset: Asset | null;
  history: RequestHistory[];
  scan_results: SecurityScanResult[];
}
```

- [ ] **Step 2: Add `ApplicationRequest` and `RequestHistory` to the import list in `api.ts`**

In `frontend/lib/api.ts`, update the import block at the top to include the new types:

```typescript
import type {
  ApplicationRequest,
  ApplicationRequestDetail,
  Assessment,
  AssessmentStatus,
  AssessmentTemplate,
  AssessmentTemplateDetail,
  AssessmentType,
  Asset,
  AssetVulnerability,
  AuditLog,
  CSVImportResult,
  DashboardData,
  PaginatedResponse,
  RequestHistory,
  Risk,
  RiskCategory,
  RiskStatus,
  SecurityScanResult,
  TemplateQuestion,
  TemplateQuestionType,
  Vendor,
  VendorCategory,
  VendorCriticality,
  VendorProfile,
  VendorStatus,
} from "./types";
```

- [ ] **Step 3: Append new API functions to the end of `frontend/lib/api.ts`**

```typescript
// --- Application Requests ---

export interface ApplicationRequestFilters {
  search?: string;
  status?: string;
  criticality?: string;
  assigned_to?: string;
  limit?: number;
  offset?: number;
}

export function getApplicationRequests(
  filters: ApplicationRequestFilters = {},
): Promise<PaginatedResponse<ApplicationRequest>> {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.status) params.set("status", filters.status);
  if (filters.criticality) params.set("criticality", filters.criticality);
  if (filters.assigned_to) params.set("assigned_to", filters.assigned_to);
  if (filters.limit != null) params.set("limit", String(filters.limit));
  if (filters.offset != null) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return fetchApi(`/api/v1/application-requests${qs ? `?${qs}` : ""}`);
}

export function getApplicationRequest(id: number): Promise<ApplicationRequestDetail> {
  return fetchApi(`/api/v1/application-requests/${id}`);
}

export function createApplicationRequest(payload: object): Promise<ApplicationRequest> {
  return fetchApi("/api/v1/application-requests", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateApplicationRequest(id: number, payload: object): Promise<ApplicationRequest> {
  return fetchApi(`/api/v1/application-requests/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function changeRequestStatus(
  id: number,
  payload: { to_status: string; changed_by: string; comment?: string },
): Promise<ApplicationRequest> {
  return fetchApi(`/api/v1/application-requests/${id}/status`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function approveRequest(
  id: number,
  payload: { approver: string; changed_by: string; comment?: string },
): Promise<ApplicationRequest> {
  return fetchApi(`/api/v1/application-requests/${id}/approve`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function rejectRequest(
  id: number,
  payload: { reason: string; changed_by: string },
): Promise<ApplicationRequest> {
  return fetchApi(`/api/v1/application-requests/${id}/reject`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function rescanRequest(id: number): Promise<void> {
  return fetchApi(`/api/v1/application-requests/${id}/rescan`, { method: "POST" });
}

export function getRequestHistory(id: number): Promise<RequestHistory[]> {
  return fetchApi(`/api/v1/application-requests/${id}/history`);
}
```

- [ ] **Step 4: Commit**

```bash
git add frontend/lib/types.ts frontend/lib/api.ts
git commit -m "feat: ApplicationRequest TypeScript types and API functions"
```

---

## Task 8: Sidebar Update

**Files:**
- Modify: `frontend/components/Sidebar.tsx`

- [ ] **Step 1: Replace `frontend/components/Sidebar.tsx` with the new version**

The new sidebar fetches request badge counts on mount. "Requests" is placed between Dashboard and Vendors.

```typescript
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { getApplicationRequests } from "@/lib/api";

const navItems = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Requests", href: "/requests", badge: true },
  { label: "Vendors", href: "/vendors" },
  { label: "Assets", href: "/assets" },
  { label: "Assessments", href: "/assessments" },
  { label: "Templates", href: "/assessments/templates", indent: true },
  { label: "Risks", href: "/risks" },
  { label: "Audit Logs", href: "/audit-logs" },
];

export default function Sidebar() {
  const pathname = usePathname();
  const [requestBadge, setRequestBadge] = useState(0);

  useEffect(() => {
    Promise.all([
      getApplicationRequests({ status: "new", limit: 1 }),
      getApplicationRequests({ status: "review", limit: 1 }),
    ])
      .then(([newRes, reviewRes]) => setRequestBadge(newRes.total + reviewRes.total))
      .catch(() => {});
  }, []);

  if (pathname.startsWith("/public")) return null;

  return (
    <aside
      className="flex flex-col min-h-screen shrink-0"
      style={{ width: 220, background: "#0f1117", borderRight: "0.5px solid #1e2433" }}
    >
      <div className="px-5 py-4" style={{ borderBottom: "0.5px solid #1e2433" }}>
        <span className="text-base font-semibold tracking-tight text-text-primary">TPRM Hub</span>
      </div>

      <nav className="flex-1 px-3 py-4 flex flex-col gap-1">
        {navItems.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.href}
              href={item.href}
              className="flex items-center justify-between py-2 text-sm font-medium transition-colors"
              style={{
                borderRadius: 8,
                background: active ? "#1e1b4b" : "transparent",
                color: active ? "#818cf8" : "#64748b",
                paddingLeft: item.indent ? 28 : 12,
                paddingRight: 12,
                fontSize: item.indent ? 12 : undefined,
              }}
            >
              <span className="flex items-center gap-1">
                {item.indent && <span style={{ marginRight: 4, opacity: 0.5 }}>↳</span>}
                {item.label}
              </span>
              {item.badge && requestBadge > 0 && (
                <span
                  className="text-xs font-semibold px-1.5 py-0.5 rounded-full"
                  style={{ background: "#4f46e5", color: "#fff", minWidth: 18, textAlign: "center" }}
                >
                  {requestBadge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
```

- [ ] **Step 2: Verify the sidebar renders without errors**

Open `http://localhost:3000/dashboard` in the browser. The sidebar should show "Requests" between Dashboard and Vendors. If there are any requests with status "new" or "review", a badge appears. No console errors.

- [ ] **Step 3: Commit**

```bash
git add frontend/components/Sidebar.tsx
git commit -m "feat: add Requests nav item with action-needed badge to sidebar"
```

---

## Task 9: Kanban Board Page

**Files:**
- Create: `frontend/app/requests/page.tsx`

- [ ] **Step 1: Create the Kanban page**

```typescript
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/Button";
import { getApplicationRequests } from "@/lib/api";
import type { ApplicationRequest, RequestCriticality, RequestStatus } from "@/lib/types";

// ── constants ─────────────────────────────────────────────────────────────────

const CRIT_COLORS: Record<RequestCriticality, { color: string; bg: string }> = {
  Critical: { color: "#f87171", bg: "#3b1a1a" },
  High:     { color: "#fb923c", bg: "#2d1f0e" },
  Medium:   { color: "#86efac", bg: "#1f2a1a" },
  Low:      { color: "#7dd3fc", bg: "#0f1f2a" },
};

const STATUS_COLUMNS: { statuses: RequestStatus[]; label: string }[] = [
  { statuses: ["new"],            label: "New Request" },
  { statuses: ["vendor_check"],   label: "Vendor Check" },
  { statuses: ["security_scan"],  label: "Security Scan" },
  { statuses: ["assessment"],     label: "Assessment" },
  { statuses: ["review"],         label: "Review" },
  { statuses: ["approved", "rejected"], label: "Approved / Rejected" },
];

function daysInStage(req: ApplicationRequest): number {
  const since = req.last_status_changed_at ?? req.created_at;
  return Math.floor((Date.now() - new Date(since).getTime()) / 86400000);
}

// ── card ──────────────────────────────────────────────────────────────────────

function RequestCard({ req }: { req: ApplicationRequest }) {
  const crit = CRIT_COLORS[req.criticality] ?? CRIT_COLORS.Medium;
  const isApproved = req.status === "approved";
  const isRejected = req.status === "rejected";
  const approvalBorder = isApproved ? "#22c55e" : isRejected ? "#ef4444" : undefined;
  const days = daysInStage(req);

  return (
    <Link href={`/requests/${req.id}`}>
      <div
        className="flex flex-col gap-2 p-3 cursor-pointer transition-colors hover:bg-white/5"
        style={{
          background: "#131720",
          border: `0.5px solid ${approvalBorder ?? "#1e2433"}`,
          borderRadius: 10,
          borderLeft: approvalBorder ? `3px solid ${approvalBorder}` : undefined,
        }}
      >
        <p className="text-sm font-medium text-white line-clamp-2">{req.title}</p>
        <p className="text-xs" style={{ color: "#64748b" }}>{req.requester_name}</p>

        <div className="flex items-center justify-between">
          <span
            className="text-xs font-medium px-2 py-0.5 rounded"
            style={{ color: crit.color, background: crit.bg }}
          >
            {req.criticality}
          </span>
          <span className="text-xs" style={{ color: "#64748b" }}>{days}d</span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs" style={{ color: "#64748b" }}>
            {req.assigned_to ?? "Unassigned"}
          </span>
          {req.status === "security_scan" && (
            <span
              className="text-xs px-1.5 py-0.5 rounded"
              style={{ background: "#1e2433", color: "#818cf8" }}
            >
              Scanning…
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

// ── column ────────────────────────────────────────────────────────────────────

function KanbanColumn({
  label,
  statuses,
  requests,
}: {
  label: string;
  statuses: RequestStatus[];
  requests: ApplicationRequest[];
}) {
  const cards = requests.filter((r) => statuses.includes(r.status as RequestStatus));
  return (
    <div className="flex flex-col gap-3" style={{ minWidth: 260, maxWidth: 280 }}>
      <div className="flex items-center justify-between px-1">
        <span className="text-sm font-semibold" style={{ color: "#f1f5f9" }}>{label}</span>
        <span
          className="text-xs font-medium px-2 py-0.5 rounded-full"
          style={{ background: "#1e2433", color: "#64748b" }}
        >
          {cards.length}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {cards.length === 0 ? (
          <div
            className="text-xs text-center py-6"
            style={{ color: "#64748b", border: "0.5px dashed #1e2433", borderRadius: 10 }}
          >
            Empty
          </div>
        ) : (
          cards.map((r) => <RequestCard key={r.id} req={r} />)
        )}
      </div>
    </div>
  );
}

// ── main ──────────────────────────────────────────────────────────────────────

export default function RequestsPage() {
  const router = useRouter();
  const [requests, setRequests] = useState<ApplicationRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filter state
  const [search, setSearch] = useState("");
  const [critFilter, setCritFilter] = useState<RequestCriticality | "">("");
  const [assigneeFilter, setAssigneeFilter] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    getApplicationRequests({ limit: 200 })
      .then((res) => setRequests(res.items))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = requests.filter((r) => {
    if (search && !r.title.toLowerCase().includes(search.toLowerCase())) return false;
    if (critFilter && r.criticality !== critFilter) return false;
    if (assigneeFilter && !(r.assigned_to ?? "").toLowerCase().includes(assigneeFilter.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="flex flex-col gap-4 p-6" style={{ minHeight: "100vh", background: "#0f1117" }}>
      {/* Topbar */}
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold" style={{ color: "#f1f5f9" }}>Requests</h1>
        <Button onClick={() => router.push("/requests/new")}>+ New Request</Button>
      </div>

      {/* Filter bar */}
      <div className="flex items-center gap-3 flex-wrap">
        <input
          className="text-sm rounded px-3 py-1.5 outline-none"
          style={{ background: "#131720", border: "0.5px solid #1e2433", color: "#f1f5f9", width: 200 }}
          placeholder="Search title…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <input
          className="text-sm rounded px-3 py-1.5 outline-none"
          style={{ background: "#131720", border: "0.5px solid #1e2433", color: "#f1f5f9", width: 160 }}
          placeholder="Assigned to…"
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
        />
        <div className="flex gap-1">
          {(["", "Low", "Medium", "High", "Critical"] as const).map((c) => (
            <button
              key={c}
              onClick={() => setCritFilter(c)}
              className="text-xs px-2 py-1 rounded transition-colors"
              style={{
                background: critFilter === c ? "#4f46e5" : "#131720",
                border: "0.5px solid #1e2433",
                color: critFilter === c ? "#fff" : "#64748b",
              }}
            >
              {c || "All"}
            </button>
          ))}
        </div>
      </div>

      {/* Board */}
      {loading ? (
        <p className="text-sm" style={{ color: "#64748b" }}>Loading…</p>
      ) : error ? (
        <p className="text-sm text-red-400">{error}</p>
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-4">
          {STATUS_COLUMNS.map((col) => (
            <KanbanColumn
              key={col.label}
              label={col.label}
              statuses={col.statuses}
              requests={filtered}
            />
          ))}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Verify the Kanban page renders**

Open `http://localhost:3000/requests`. You should see 6 columns, empty but labeled. The test request from Task 6 (status "vendor_check") appears in the Vendor Check column. No console errors.

- [ ] **Step 3: Commit**

```bash
git add frontend/app/requests/page.tsx
git commit -m "feat: Requests Kanban board page"
```

---

## Task 10: Wizard Page

**Files:**
- Create: `frontend/app/requests/new/page.tsx`

- [ ] **Step 1: Create the wizard page**

```typescript
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/Button";
import VendorCombobox from "@/components/VendorCombobox";
import {
  createApplicationRequest,
  createAsset,
  createVendor,
  getAssets,
  getVendor,
} from "@/lib/api";
import type { Asset, RequestCriticality, Vendor } from "@/lib/types";

// ── types ─────────────────────────────────────────────────────────────────────

interface WizardState {
  // Step 1
  title: string;
  description: string;
  business_justification: string;
  requester_name: string;
  requester_email: string;
  criticality: RequestCriticality | "";
  servicenow_reference: string;
  // Step 2
  vendorMode: "find" | "create";
  vendorId: number | null;
  vendorData: Vendor | null;
  newVendorName: string;
  newVendorCategory: string;
  newVendorCountry: string;
  newVendorEmail: string;
  // Step 3
  assetMode: "find" | "create";
  assetId: number | null;
  newAssetName: string;
  newAssetType: string;
  newAssetVersion: string;
  newAssetClassification: string;
  // Step 4
  auto_scan: boolean;
}

const INITIAL: WizardState = {
  title: "", description: "", business_justification: "",
  requester_name: "", requester_email: "", criticality: "",
  servicenow_reference: "",
  vendorMode: "find", vendorId: null, vendorData: null,
  newVendorName: "", newVendorCategory: "Software Vendor", newVendorCountry: "", newVendorEmail: "",
  assetMode: "find", assetId: null,
  newAssetName: "", newAssetType: "Software", newAssetVersion: "",
  newAssetClassification: "Internal",
  auto_scan: true,
};

const CRITS: RequestCriticality[] = ["Low", "Medium", "High", "Critical"];
const CRIT_COLORS: Record<RequestCriticality, { color: string; bg: string }> = {
  Critical: { color: "#f87171", bg: "#3b1a1a" },
  High:     { color: "#fb923c", bg: "#2d1f0e" },
  Medium:   { color: "#86efac", bg: "#1f2a1a" },
  Low:      { color: "#7dd3fc", bg: "#0f1f2a" },
};
const VENDOR_CATEGORIES = ["Cloud Provider", "Software Vendor", "Consultant", "Hardware", "Other"];
const ASSET_TYPES = ["Software", "SaaS", "API", "On-Premise", "Hardware"];
const DATA_CLASSIFICATIONS = ["Public", "Internal", "Confidential", "Restricted"];

// ── progress indicator ────────────────────────────────────────────────────────

function StepIndicator({ current, total }: { current: number; total: number }) {
  const labels = ["Request Details", "Vendor", "Software / Asset", "Review & Submit"];
  return (
    <div className="flex items-center gap-2 mb-8">
      {labels.map((label, i) => {
        const step = i + 1;
        const done = step < current;
        const active = step === current;
        return (
          <div key={step} className="flex items-center gap-2">
            <div className="flex flex-col items-center gap-1">
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold"
                style={{
                  background: done ? "#4f46e5" : active ? "#4f46e5" : "#1e2433",
                  color: done || active ? "#fff" : "#64748b",
                }}
              >
                {done ? "✓" : step}
              </div>
              <span className="text-xs whitespace-nowrap" style={{ color: active ? "#818cf8" : "#64748b" }}>
                {label}
              </span>
            </div>
            {i < total - 1 && (
              <div className="h-px mb-5" style={{ width: 40, background: step < current ? "#4f46e5" : "#1e2433" }} />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── field helpers ─────────────────────────────────────────────────────────────

function Field({ label, required, error, children }: {
  label: string; required?: boolean; error?: string; children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-sm font-medium" style={{ color: "#f1f5f9" }}>
        {label}{required && <span className="text-red-400 ml-1">*</span>}
      </label>
      {children}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

const inputStyle = {
  background: "#131720", border: "0.5px solid #1e2433", borderRadius: 8,
  color: "#f1f5f9", padding: "8px 12px", fontSize: 14, outline: "none", width: "100%",
} as React.CSSProperties;

const textareaStyle = { ...inputStyle, minHeight: 80, resize: "vertical" as const };

// ── steps ─────────────────────────────────────────────────────────────────────

function Step1({
  state, update, errors,
}: { state: WizardState; update: (p: Partial<WizardState>) => void; errors: Record<string, string> }) {
  return (
    <div className="flex flex-col gap-4">
      <Field label="Title" required error={errors.title}>
        <input style={inputStyle} value={state.title} onChange={(e) => update({ title: e.target.value })} placeholder="e.g. Slack Workspace Integration" />
      </Field>
      <Field label="Description">
        <textarea style={textareaStyle} value={state.description} onChange={(e) => update({ description: e.target.value })} placeholder="What is this software and what will it be used for?" />
      </Field>
      <Field label="Business Justification">
        <textarea style={textareaStyle} value={state.business_justification} onChange={(e) => update({ business_justification: e.target.value })} placeholder="Why is this software needed?" />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Requester Name" required error={errors.requester_name}>
          <input style={inputStyle} value={state.requester_name} onChange={(e) => update({ requester_name: e.target.value })} />
        </Field>
        <Field label="Requester Email" required error={errors.requester_email}>
          <input style={inputStyle} type="email" value={state.requester_email} onChange={(e) => update({ requester_email: e.target.value })} />
        </Field>
      </div>
      <Field label="Criticality" required error={errors.criticality}>
        <div className="flex gap-2">
          {CRITS.map((c) => {
            const col = CRIT_COLORS[c];
            const active = state.criticality === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => update({ criticality: c })}
                className="px-3 py-1.5 rounded text-sm font-medium transition-colors"
                style={{
                  background: active ? col.bg : "#131720",
                  border: `0.5px solid ${active ? col.color : "#1e2433"}`,
                  color: active ? col.color : "#64748b",
                }}
              >
                {c}
              </button>
            );
          })}
        </div>
      </Field>
      <Field label="ServiceNow Ticket ID">
        <input style={inputStyle} value={state.servicenow_reference} onChange={(e) => update({ servicenow_reference: e.target.value })} placeholder="Optional" />
      </Field>
    </div>
  );
}

function Step2({
  state, update, errors,
}: { state: WizardState; update: (p: Partial<WizardState>) => void; errors: Record<string, string> }) {
  const handleVendorSelect = useCallback(async (id: number) => {
    update({ vendorId: id, vendorData: null });
    try {
      const v = await getVendor(id);
      update({ vendorData: v });
    } catch { /* show nothing extra */ }
  }, [update]);

  return (
    <div className="flex flex-col gap-4">
      {/* Mode toggle */}
      <div className="flex gap-2">
        {(["find", "create"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => update({ vendorMode: m, vendorId: null, vendorData: null })}
            className="px-4 py-2 rounded text-sm font-medium"
            style={{
              background: state.vendorMode === m ? "#4f46e5" : "#131720",
              border: "0.5px solid #1e2433",
              color: state.vendorMode === m ? "#fff" : "#64748b",
            }}
          >
            {m === "find" ? "Find existing vendor" : "Create new vendor"}
          </button>
        ))}
      </div>

      {state.vendorMode === "find" ? (
        <>
          <VendorCombobox value={state.vendorId} onChange={handleVendorSelect} error={errors.vendor} />
          {state.vendorData && (
            <div className="p-3 rounded" style={{ background: "#1e2433", border: "0.5px solid #1e2433" }}>
              <p className="text-sm font-medium" style={{ color: "#f1f5f9" }}>{state.vendorData.name}</p>
              <p className="text-xs mt-1" style={{ color: "#64748b" }}>
                Criticality: <span style={{ color: "#818cf8" }}>{state.vendorData.criticality}</span>
                {state.vendorData.risk_score != null && (
                  <span className="ml-3">Risk score: <span style={{ color: "#818cf8" }}>{state.vendorData.risk_score}</span></span>
                )}
              </p>
            </div>
          )}
        </>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Vendor Name" required error={errors.newVendorName}>
            <input style={inputStyle} value={state.newVendorName} onChange={(e) => update({ newVendorName: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Category">
              <select style={inputStyle} value={state.newVendorCategory} onChange={(e) => update({ newVendorCategory: e.target.value })}>
                {VENDOR_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Country">
              <input style={inputStyle} value={state.newVendorCountry} onChange={(e) => update({ newVendorCountry: e.target.value })} />
            </Field>
          </div>
          <Field label="Contact Email" required error={errors.newVendorEmail}>
            <input style={inputStyle} type="email" value={state.newVendorEmail} onChange={(e) => update({ newVendorEmail: e.target.value })} />
          </Field>
        </div>
      )}
    </div>
  );
}

function Step3({
  state, update, errors,
}: { state: WizardState; update: (p: Partial<WizardState>) => void; errors: Record<string, string> }) {
  const [assetSearch, setAssetSearch] = useState("");
  const [assetResults, setAssetResults] = useState<Asset[]>([]);
  const searchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (state.assetMode !== "find") return;
    if (searchRef.current) clearTimeout(searchRef.current);
    searchRef.current = setTimeout(() => {
      getAssets({
        search: assetSearch || undefined,
        vendor_id: state.vendorId ?? undefined,
        limit: 20,
      })
        .then((r) => setAssetResults(r.items))
        .catch(() => {});
    }, 300);
    return () => { if (searchRef.current) clearTimeout(searchRef.current); };
  }, [assetSearch, state.assetMode, state.vendorId]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        {(["find", "create"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => update({ assetMode: m, assetId: null })}
            className="px-4 py-2 rounded text-sm font-medium"
            style={{
              background: state.assetMode === m ? "#4f46e5" : "#131720",
              border: "0.5px solid #1e2433",
              color: state.assetMode === m ? "#fff" : "#64748b",
            }}
          >
            {m === "find" ? "Find existing asset" : "Create new asset"}
          </button>
        ))}
      </div>

      {state.assetMode === "find" ? (
        <div className="flex flex-col gap-2">
          <Field label="Search assets" error={errors.asset}>
            <input
              style={inputStyle}
              placeholder="Type to search…"
              value={assetSearch}
              onChange={(e) => setAssetSearch(e.target.value)}
            />
          </Field>
          <div className="flex flex-col gap-1 max-h-60 overflow-y-auto">
            {assetResults.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => update({ assetId: a.id })}
                className="text-left px-3 py-2 rounded text-sm transition-colors"
                style={{
                  background: state.assetId === a.id ? "#4f46e5" : "#131720",
                  border: `0.5px solid ${state.assetId === a.id ? "#4f46e5" : "#1e2433"}`,
                  color: state.assetId === a.id ? "#fff" : "#f1f5f9",
                }}
              >
                <span className="font-medium">{a.name}</span>
                <span className="ml-2 text-xs" style={{ color: state.assetId === a.id ? "#c7d2fe" : "#64748b" }}>
                  {a.type} · v{a.version ?? "?"}
                </span>
              </button>
            ))}
            {assetResults.length === 0 && (
              <p className="text-xs text-center py-4" style={{ color: "#64748b" }}>No assets found</p>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Asset Name" required error={errors.newAssetName}>
            <input style={inputStyle} value={state.newAssetName} onChange={(e) => update({ newAssetName: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Type">
              <select style={inputStyle} value={state.newAssetType} onChange={(e) => update({ newAssetType: e.target.value })}>
                {ASSET_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Version" required error={errors.newAssetVersion}>
              <input style={inputStyle} value={state.newAssetVersion} onChange={(e) => update({ newAssetVersion: e.target.value })} placeholder="e.g. 4.2.1" />
            </Field>
          </div>
          <Field label="Data Classification">
            <select style={inputStyle} value={state.newAssetClassification} onChange={(e) => update({ newAssetClassification: e.target.value })}>
              {DATA_CLASSIFICATIONS.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
        </div>
      )}
    </div>
  );
}

function Step4({ state, update }: { state: WizardState; update: (p: Partial<WizardState>) => void }) {
  const hasVendor = state.vendorMode === "find" ? !!state.vendorId : !!state.newVendorName;
  const hasAsset = state.assetMode === "find" ? !!state.assetId : !!state.newAssetName;

  return (
    <div className="flex flex-col gap-4">
      <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
        <h3 className="text-sm font-semibold mb-3" style={{ color: "#818cf8" }}>Request Details</h3>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt style={{ color: "#64748b" }}>Title</dt><dd style={{ color: "#f1f5f9" }}>{state.title}</dd>
          <dt style={{ color: "#64748b" }}>Criticality</dt><dd style={{ color: "#f1f5f9" }}>{state.criticality}</dd>
          <dt style={{ color: "#64748b" }}>Requester</dt><dd style={{ color: "#f1f5f9" }}>{state.requester_name} ({state.requester_email})</dd>
          {state.servicenow_reference && (
            <><dt style={{ color: "#64748b" }}>ServiceNow</dt><dd style={{ color: "#f1f5f9" }}>{state.servicenow_reference}</dd></>
          )}
        </dl>
      </div>

      <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
        <h3 className="text-sm font-semibold mb-3" style={{ color: "#818cf8" }}>Vendor</h3>
        <p className="text-sm" style={{ color: "#f1f5f9" }}>
          {state.vendorMode === "find"
            ? state.vendorData?.name ?? `Vendor ID ${state.vendorId}`
            : `New: ${state.newVendorName} (${state.newVendorCategory})`}
        </p>
      </div>

      <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
        <h3 className="text-sm font-semibold mb-3" style={{ color: "#818cf8" }}>Software / Asset</h3>
        <p className="text-sm" style={{ color: "#f1f5f9" }}>
          {state.assetMode === "find"
            ? `Asset ID ${state.assetId}`
            : `New: ${state.newAssetName} v${state.newAssetVersion} (${state.newAssetType})`}
        </p>
      </div>

      {hasVendor && hasAsset && (
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={state.auto_scan}
            onChange={(e) => update({ auto_scan: e.target.checked })}
            className="w-4 h-4 accent-indigo-500"
          />
          <span className="text-sm" style={{ color: "#f1f5f9" }}>
            Automatically start security scan after submission
          </span>
        </label>
      )}
    </div>
  );
}

// ── main ──────────────────────────────────────────────────────────────────────

export default function NewRequestPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [state, setState] = useState<WizardState>(INITIAL);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const update = useCallback((patch: Partial<WizardState>) => {
    setState((s) => ({ ...s, ...patch }));
    setErrors({});
  }, []);

  function validateStep(s: number): Record<string, string> {
    const e: Record<string, string> = {};
    if (s === 1) {
      if (!state.title.trim()) e.title = "Title is required";
      if (!state.requester_name.trim()) e.requester_name = "Name is required";
      if (!state.requester_email.trim()) e.requester_email = "Email is required";
      if (!state.criticality) e.criticality = "Select a criticality level";
    }
    if (s === 2) {
      if (state.vendorMode === "find" && !state.vendorId) e.vendor = "Select or create a vendor";
      if (state.vendorMode === "create") {
        if (!state.newVendorName.trim()) e.newVendorName = "Vendor name is required";
        if (!state.newVendorEmail.trim()) e.newVendorEmail = "Contact email is required";
      }
    }
    if (s === 3) {
      if (state.assetMode === "find" && !state.assetId) e.asset = "Select or create an asset";
      if (state.assetMode === "create") {
        if (!state.newAssetName.trim()) e.newAssetName = "Asset name is required";
        if (!state.newAssetVersion.trim()) e.newAssetVersion = "Version is required";
      }
    }
    return e;
  }

  function next() {
    const e = validateStep(step);
    if (Object.keys(e).length > 0) { setErrors(e); return; }
    setStep((s) => s + 1);
  }

  async function submit() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      let vendorId = state.vendorId;
      let assetId = state.assetId;

      if (state.vendorMode === "create") {
        const v = await createVendor({
          name: state.newVendorName,
          criticality: state.criticality || "Medium",
          status: "Active",
          category: state.newVendorCategory as never,
          country: state.newVendorCountry || null,
          primary_contact_email: state.newVendorEmail,
          website: null,
          primary_contact_name: null,
          notes: null,
        });
        vendorId = v.id;
      }

      if (state.assetMode === "create") {
        const a = await createAsset({
          vendor_id: vendorId!,
          name: state.newAssetName,
          type: state.newAssetType as never,
          version: state.newAssetVersion,
          description: null,
          owner: null,
          license_expiry: null,
          data_classification: state.newAssetClassification as never,
        });
        assetId = a.id;
      }

      await createApplicationRequest({
        title: state.title,
        description: state.description || null,
        requester_name: state.requester_name,
        requester_email: state.requester_email,
        business_justification: state.business_justification || null,
        servicenow_reference: state.servicenow_reference || null,
        criticality: state.criticality,
        vendor_id: vendorId,
        asset_id: assetId,
        auto_scan: state.auto_scan,
      });

      router.push("/requests");
    } catch (e: unknown) {
      setSubmitError(e instanceof Error ? e.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="flex flex-col items-center min-h-screen p-8"
      style={{ background: "#0f1117" }}
    >
      <div className="w-full max-w-2xl">
        <div className="mb-6">
          <h1 className="text-xl font-semibold" style={{ color: "#f1f5f9" }}>New Application Request</h1>
        </div>

        <StepIndicator current={step} total={4} />

        <div className="p-6 rounded mb-6" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          {step === 1 && <Step1 state={state} update={update} errors={errors} />}
          {step === 2 && <Step2 state={state} update={update} errors={errors} />}
          {step === 3 && <Step3 state={state} update={update} errors={errors} />}
          {step === 4 && <Step4 state={state} update={update} />}
        </div>

        {submitError && <p className="text-sm text-red-400 mb-4">{submitError}</p>}

        <div className="flex justify-between">
          <Button
            onClick={() => setStep((s) => s - 1)}
            style={{ background: "transparent", border: "0.5px solid #1e2433", color: "#64748b" }}
            disabled={step === 1}
          >
            Back
          </Button>
          {step < 4 ? (
            <Button onClick={next}>Next</Button>
          ) : (
            <Button onClick={submit} disabled={submitting}>
              {submitting ? "Submitting…" : "Submit Request"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify the wizard renders and submits**

Open `http://localhost:3000/requests/new`. Walk through all 4 steps with valid data. On submit, confirm redirect to `/requests` and the new request appears on the Kanban board. Verify in the backend logs that no errors occur.

- [ ] **Step 3: Commit**

```bash
git add frontend/app/requests/new/page.tsx
git commit -m "feat: 4-step New Application Request wizard"
```

---

## Task 11: Request Detail Page + SecurityIntelPanel Patch

**Files:**
- Create: `frontend/app/requests/[id]/page.tsx`
- Modify: `frontend/components/SecurityIntelPanel.tsx`

- [ ] **Step 1: Add optional `onScan` prop to `SecurityIntelPanel`**

In `frontend/components/SecurityIntelPanel.tsx`, find the `Props` interface and `handleScan` function:

**Change the Props interface** (around line 350):
```typescript
interface Props {
  assetId: number;
  vendorId: number;
  onScan?: () => Promise<void>;
}
```

**Change the function signature** (around line 355):
```typescript
export default function SecurityIntelPanel({ assetId, vendorId, onScan }: Props) {
```

**Change `handleScan`** (around line 386) to use `onScan` when provided:
```typescript
  const handleScan = async () => {
    setError(null);
    setScanning(true);
    setSelectedCveIds(new Set());
    setBulkStatus(null);
    try {
      if (onScan) {
        await onScan();
      } else {
        await triggerSecurityScan(assetId);
      }
      await fetchStatus();
      pollRef.current = setInterval(fetchStatus, 2000);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to start scan");
      setScanning(false);
    }
  };
```

- [ ] **Step 2: Create the request detail page**

```typescript
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

import SecurityIntelPanel from "@/components/SecurityIntelPanel";
import { Button } from "@/components/ui/Button";
import {
  approveRequest,
  changeRequestStatus,
  getApplicationRequest,
  getAssessments,
  rejectRequest,
  rescanRequest,
  updateApplicationRequest,
} from "@/lib/api";
import type { ApplicationRequestDetail, Assessment, RequestCriticality, RequestStatus } from "@/lib/types";

// ── constants ─────────────────────────────────────────────────────────────────

const CRIT_COLORS: Record<RequestCriticality, { color: string; bg: string }> = {
  Critical: { color: "#f87171", bg: "#3b1a1a" },
  High:     { color: "#fb923c", bg: "#2d1f0e" },
  Medium:   { color: "#86efac", bg: "#1f2a1a" },
  Low:      { color: "#7dd3fc", bg: "#0f1f2a" },
};

const STATUS_COLORS: Record<string, { color: string; bg: string }> = {
  new:            { color: "#94a3b8", bg: "#1e2433" },
  vendor_check:   { color: "#818cf8", bg: "#1e1b4b" },
  security_scan:  { color: "#fb923c", bg: "#2d1f0e" },
  assessment:     { color: "#86efac", bg: "#1f2a1a" },
  review:         { color: "#fbbf24", bg: "#292010" },
  approved:       { color: "#4ade80", bg: "#0f2a1a" },
  rejected:       { color: "#f87171", bg: "#3b1a1a" },
};

const STATUS_LABELS: Record<string, string> = {
  new: "New Request", vendor_check: "Vendor Check", security_scan: "Security Scan",
  assessment: "Assessment", review: "Review", approved: "Approved", rejected: "Rejected",
};

const NEXT_STATUS: Partial<Record<RequestStatus, RequestStatus>> = {
  new: "vendor_check",
  vendor_check: "security_scan",
  security_scan: "assessment",
  assessment: "review",
};

// ── helpers ───────────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  const col = STATUS_COLORS[status] ?? { color: "#94a3b8", bg: "#1e2433" };
  return (
    <span className="text-xs font-medium px-2 py-0.5 rounded" style={{ color: col.color, background: col.bg }}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

function CritBadge({ criticality }: { criticality: RequestCriticality }) {
  const col = CRIT_COLORS[criticality];
  return (
    <span className="text-xs font-medium px-2 py-0.5 rounded" style={{ color: col.color, background: col.bg }}>
      {criticality}
    </span>
  );
}

function InlineEdit({ value, onSave, placeholder }: {
  value: string | null; onSave: (v: string) => Promise<void>; placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [saving, setSaving] = useState(false);

  if (!editing) {
    return (
      <button
        onClick={() => { setDraft(value ?? ""); setEditing(true); }}
        className="text-sm text-left"
        style={{ color: value ? "#f1f5f9" : "#64748b" }}
      >
        {value || placeholder || "—"}
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <input
        autoFocus
        className="text-sm rounded px-2 py-1 flex-1 outline-none"
        style={{ background: "#1e2433", border: "0.5px solid #4f46e5", color: "#f1f5f9" }}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            setSaving(true);
            onSave(draft).finally(() => { setSaving(false); setEditing(false); });
          }
          if (e.key === "Escape") setEditing(false);
        }}
      />
      <button
        onClick={() => {
          setSaving(true);
          onSave(draft).finally(() => { setSaving(false); setEditing(false); });
        }}
        className="text-xs px-2 py-1 rounded"
        style={{ background: "#4f46e5", color: "#fff" }}
        disabled={saving}
      >
        {saving ? "…" : "Save"}
      </button>
    </div>
  );
}

// ── main ──────────────────────────────────────────────────────────────────────

export default function RequestDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [req, setReq] = useState<ApplicationRequestDetail | null>(null);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [panelKey, setPanelKey] = useState(0);

  // Approval/rejection inline form
  const [approvalMode, setApprovalMode] = useState<"none" | "approve" | "reject">("none");
  const [approvalComment, setApprovalComment] = useState("");
  const [approverName, setApproverName] = useState("");
  const [approvalSaving, setApprovalSaving] = useState(false);

  const loadRequest = useCallback(() => {
    getApplicationRequest(Number(id))
      .then(setReq)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => { loadRequest(); }, [loadRequest]);

  useEffect(() => {
    if (!req?.vendor_id) return;
    getAssessments({ vendor_id: req.vendor_id, limit: 10 })
      .then((r) => setAssessments(r.items))
      .catch(() => {});
  }, [req?.vendor_id]);

  if (loading) return <p className="p-6 text-sm" style={{ color: "#64748b" }}>Loading…</p>;
  if (error || !req) return <p className="p-6 text-sm text-red-400">{error ?? "Not found"}</p>;

  const nextStatus = NEXT_STATUS[req.status as RequestStatus];
  const isTerminal = req.status === "approved" || req.status === "rejected";

  async function handleAdvance() {
    if (!nextStatus) return;
    await changeRequestStatus(req!.id, { to_status: nextStatus, changed_by: "System" });
    loadRequest();
  }

  async function handleApprove() {
    setApprovalSaving(true);
    try {
      await approveRequest(req!.id, {
        approver: approverName || "System",
        changed_by: "System",
        comment: approvalComment || undefined,
      });
      setApprovalMode("none");
      loadRequest();
    } finally {
      setApprovalSaving(false);
    }
  }

  async function handleReject() {
    if (!approvalComment.trim()) return;
    setApprovalSaving(true);
    try {
      await rejectRequest(req!.id, { reason: approvalComment, changed_by: "System" });
      setApprovalMode("none");
      loadRequest();
    } finally {
      setApprovalSaving(false);
    }
  }

  async function handleRescan() {
    await rescanRequest(req!.id);
    setPanelKey((k) => k + 1);
    loadRequest();
  }

  return (
    <div className="flex gap-6 p-6" style={{ minHeight: "100vh", background: "#0f1117" }}>
      {/* Main content */}
      <div className="flex-1 flex flex-col gap-4 min-w-0">

        {/* Header card */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <div className="flex items-start gap-3 flex-wrap mb-2">
            <h1 className="text-lg font-semibold flex-1" style={{ color: "#f1f5f9" }}>{req.title}</h1>
            <CritBadge criticality={req.criticality as RequestCriticality} />
            <StatusBadge status={req.status} />
          </div>
          <p className="text-sm mb-1" style={{ color: "#64748b" }}>
            {req.requester_name} · <a href={`mailto:${req.requester_email}`} style={{ color: "#818cf8" }}>{req.requester_email}</a>
          </p>
          {req.business_justification && (
            <p className="text-sm mt-2" style={{ color: "#94a3b8" }}>{req.business_justification}</p>
          )}
          {req.servicenow_reference && (
            <p className="text-xs mt-1" style={{ color: "#64748b" }}>
              ServiceNow: <span style={{ color: "#818cf8" }}>{req.servicenow_reference}</span>
            </p>
          )}
        </div>

        {/* Vendor card */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <h2 className="text-sm font-semibold mb-2" style={{ color: "#818cf8" }}>Vendor</h2>
          {req.vendor ? (
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium" style={{ color: "#f1f5f9" }}>{req.vendor.name}</p>
                <p className="text-xs mt-0.5" style={{ color: "#64748b" }}>
                  Criticality: {req.vendor.criticality}
                  {req.vendor.risk_score != null && ` · Risk score: ${req.vendor.risk_score}`}
                </p>
              </div>
              <Link href={`/vendors/${req.vendor.id}`} className="text-xs" style={{ color: "#818cf8" }}>
                Open Profile →
              </Link>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "#64748b" }}>No vendor linked yet.</p>
          )}
        </div>

        {/* Asset card */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <h2 className="text-sm font-semibold mb-2" style={{ color: "#818cf8" }}>Software / Asset</h2>
          {req.asset ? (
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium" style={{ color: "#f1f5f9" }}>{req.asset.name}</p>
                <p className="text-xs mt-0.5" style={{ color: "#64748b" }}>
                  {req.asset.type} · v{req.asset.version ?? "?"}
                </p>
              </div>
              <Link href={`/assets/${req.asset.id}`} className="text-xs" style={{ color: "#818cf8" }}>
                Open Asset →
              </Link>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "#64748b" }}>No asset linked yet.</p>
          )}
        </div>

        {/* Security Intelligence Panel */}
        {req.asset_id && (
          <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold" style={{ color: "#818cf8" }}>Security Intelligence</h2>
              <Button
                onClick={handleRescan}
                style={{ fontSize: 12, padding: "4px 10px", background: "transparent", border: "0.5px solid #1e2433", color: "#64748b" }}
              >
                Re-scan
              </Button>
            </div>
            <SecurityIntelPanel
              key={panelKey}
              assetId={req.asset_id}
              vendorId={req.vendor_id ?? 0}
              onScan={handleRescan}
            />
          </div>
        )}

        {/* Assessments */}
        {req.vendor_id && (
          <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
            <h2 className="text-sm font-semibold mb-2" style={{ color: "#818cf8" }}>
              Assessments for this vendor
            </h2>
            {assessments.length === 0 ? (
              <p className="text-sm" style={{ color: "#64748b" }}>No assessments yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {assessments.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-sm">
                    <span style={{ color: "#f1f5f9" }}>{a.type.replace(/_/g, " ")}</span>
                    <div className="flex items-center gap-3">
                      <span style={{ color: "#64748b" }}>{a.status}</span>
                      <Link href={`/assessments/${a.id}`} className="text-xs" style={{ color: "#818cf8" }}>
                        Open →
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* History timeline */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <h2 className="text-sm font-semibold mb-3" style={{ color: "#818cf8" }}>Status History</h2>
          {req.history.length === 0 ? (
            <p className="text-sm" style={{ color: "#64748b" }}>No history yet.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {req.history.map((h) => (
                <div key={h.id} className="flex items-start gap-3">
                  <div className="w-2 h-2 rounded-full mt-1.5 shrink-0" style={{ background: "#4f46e5" }} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {h.from_status && (
                        <StatusBadge status={h.from_status} />
                      )}
                      {h.from_status && <span style={{ color: "#64748b", fontSize: 12 }}>→</span>}
                      <StatusBadge status={h.to_status} />
                      <span className="text-xs" style={{ color: "#64748b" }}>by {h.changed_by}</span>
                      <span className="text-xs" style={{ color: "#64748b" }}>
                        {new Date(h.created_at).toLocaleString()}
                      </span>
                    </div>
                    {h.comment && (
                      <p className="text-xs mt-0.5" style={{ color: "#94a3b8" }}>{h.comment}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Sidebar */}
      <div className="shrink-0 flex flex-col gap-4" style={{ width: 280 }}>

        {/* Current status + advance */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <p className="text-xs font-medium mb-2" style={{ color: "#64748b" }}>Current Status</p>
          <StatusBadge status={req.status} />
          {!isTerminal && nextStatus && (
            <Button className="w-full mt-3 text-sm" onClick={handleAdvance}>
              Advance to {STATUS_LABELS[nextStatus] ?? nextStatus}
            </Button>
          )}
          {req.status === "review" && (
            <div className="flex gap-2 mt-2">
              <button
                onClick={() => setApprovalMode("approve")}
                className="flex-1 py-2 rounded text-sm font-medium"
                style={{ background: "#0f2a1a", border: "0.5px solid #22c55e", color: "#4ade80" }}
              >
                Approve
              </button>
              <button
                onClick={() => setApprovalMode("reject")}
                className="flex-1 py-2 rounded text-sm font-medium"
                style={{ background: "#3b1a1a", border: "0.5px solid #ef4444", color: "#f87171" }}
              >
                Reject
              </button>
            </div>
          )}

          {/* Inline approval form */}
          {approvalMode !== "none" && (
            <div className="mt-3 flex flex-col gap-2">
              {approvalMode === "approve" && (
                <input
                  className="text-sm rounded px-2 py-1.5 outline-none w-full"
                  style={{ background: "#1e2433", border: "0.5px solid #1e2433", color: "#f1f5f9" }}
                  placeholder="Your name (approver)"
                  value={approverName}
                  onChange={(e) => setApproverName(e.target.value)}
                />
              )}
              <textarea
                className="text-sm rounded px-2 py-1.5 outline-none w-full"
                style={{ background: "#1e2433", border: "0.5px solid #1e2433", color: "#f1f5f9", minHeight: 60 }}
                placeholder={approvalMode === "reject" ? "Rejection reason (required)" : "Comment (optional)"}
                value={approvalComment}
                onChange={(e) => setApprovalComment(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  onClick={approvalMode === "approve" ? handleApprove : handleReject}
                  disabled={approvalSaving || (approvalMode === "reject" && !approvalComment.trim())}
                  className="flex-1 py-1.5 rounded text-xs font-medium"
                  style={{
                    background: approvalMode === "approve" ? "#4ade80" : "#ef4444",
                    color: "#fff",
                  }}
                >
                  {approvalSaving ? "…" : "Confirm"}
                </button>
                <button
                  onClick={() => setApprovalMode("none")}
                  className="flex-1 py-1.5 rounded text-xs"
                  style={{ background: "#1e2433", color: "#64748b" }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Assigned to */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <p className="text-xs font-medium mb-2" style={{ color: "#64748b" }}>Assigned To</p>
          <InlineEdit
            value={req.assigned_to}
            placeholder="Click to assign"
            onSave={async (v) => {
              await updateApplicationRequest(req.id, { assigned_to: v || null });
              loadRequest();
            }}
          />
        </div>

        {/* Approver */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <p className="text-xs font-medium mb-2" style={{ color: "#64748b" }}>Approver</p>
          <InlineEdit
            value={req.approver}
            placeholder="Click to set approver"
            onSave={async (v) => {
              await updateApplicationRequest(req.id, { approver: v || null });
              loadRequest();
            }}
          />
        </div>

        {/* Quick links */}
        {(req.vendor_id || req.asset_id) && (
          <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
            <p className="text-xs font-medium mb-2" style={{ color: "#64748b" }}>Quick Links</p>
            <div className="flex flex-col gap-1">
              {req.vendor_id && (
                <Link href={`/vendors/${req.vendor_id}`} className="text-xs" style={{ color: "#818cf8" }}>
                  → Open Vendor Profile
                </Link>
              )}
              {req.asset_id && (
                <Link href={`/assets/${req.asset_id}`} className="text-xs" style={{ color: "#818cf8" }}>
                  → Open Asset Profile
                </Link>
              )}
              {req.vendor_id && (
                <Link href={`/assessments?vendor_id=${req.vendor_id}`} className="text-xs" style={{ color: "#818cf8" }}>
                  → View Assessments
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Verify `getAssessments` is imported from `api.ts`**

`getAssessments` must exist in `frontend/lib/api.ts`. Search for it:
```bash
grep -n "getAssessments" frontend/lib/api.ts
```

If not found, add this function before the Risks section in `api.ts`:
```typescript
export interface AssessmentFilters {
  vendor_id?: number;
  type?: string;
  status?: string;
  limit?: number;
  offset?: number;
}

export function getAssessments(filters: AssessmentFilters = {}): Promise<PaginatedResponse<Assessment>> {
  const params = new URLSearchParams();
  if (filters.vendor_id != null) params.set("vendor_id", String(filters.vendor_id));
  if (filters.type) params.set("type", filters.type);
  if (filters.status) params.set("status", filters.status);
  if (filters.limit != null) params.set("limit", String(filters.limit));
  if (filters.offset != null) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return fetchApi(`/api/v1/assessments${qs ? `?${qs}` : ""}`);
}
```

- [ ] **Step 4: Verify the detail page end-to-end**

1. Open `http://localhost:3000/requests` and click a request card.
2. Confirm: header shows title, criticality badge, status badge, requester name.
3. Confirm: "Advance to..." button appears (unless status is approved/rejected).
4. Click "Advance" — status changes, history timeline updates.
5. Advance to "review" — Approve/Reject buttons appear.
6. Click "Approve" — enter approver name and comment, confirm. Status becomes "Approved".
7. If request has an asset, the Security Intelligence Panel renders.
8. No console errors.

- [ ] **Step 5: Commit**

```bash
git add frontend/app/requests/[id]/page.tsx frontend/components/SecurityIntelPanel.tsx
git commit -m "feat: request detail page with SecurityIntelPanel onScan override"
```

---

## Task 12: Update Handoff Guide

**Files:**
- Modify: `agent_handoff_guide.md`

- [ ] **Step 1: Add the new module to Build Status in `agent_handoff_guide.md`**

After the Phase 6 section in Build Status, add a new section:

```markdown
### Application Request Workflow (New Module)
- ✅ Alembic migration `0006_application_requests.py` — `application_requests` and `application_request_history` tables; `applicationrequeststatus` and `applicationrequestcriticality` PostgreSQL enums
- ✅ `ApplicationRequest` + `ApplicationRequestHistory` SQLAlchemy models (`backend/app/models/application_request.py`)
- ✅ Pydantic schemas: `ApplicationRequestCreate`, `ApplicationRequestUpdate`, `ApplicationRequestRead`, `ApplicationRequestDetail`, `StatusChangePayload`, `ApprovePayload`, `RejectPayload`, `HistoryRead` (`backend/app/schemas/application_request.py`)
- ✅ Scan wrapper service: `run_request_scan(asset_id, request_id)` — calls `run_full_scan` then auto-advances request status from `security_scan → assessment` (`backend/app/services/request_scan.py`)
- ✅ 9 REST endpoints under `GET|POST /api/v1/application-requests`, `GET|PUT /api/v1/application-requests/{id}`, `PUT /{id}/status`, `POST /{id}/approve`, `POST /{id}/reject`, `POST /{id}/rescan`, `GET /{id}/history`
- ✅ TypeScript types: `ApplicationRequest`, `RequestHistory`, `ApplicationRequestDetail`, `RequestStatus`, `RequestCriticality` added to `frontend/lib/types.ts`
- ✅ 9 API functions: `getApplicationRequests`, `getApplicationRequest`, `createApplicationRequest`, `updateApplicationRequest`, `changeRequestStatus`, `approveRequest`, `rejectRequest`, `rescanRequest`, `getRequestHistory` added to `frontend/lib/api.ts`
- ✅ Sidebar: "Requests" nav item added above Vendors with badge showing count of `new` + `review` requests (`frontend/components/Sidebar.tsx`)
- ✅ Kanban board (`/requests`): horizontal 6-column layout; client-side grouping from single list call; filter bar (search, criticality, assigned to); clickable cards with criticality badge, days in stage, scan indicator
- ✅ 4-step wizard (`/requests/new`): Request Details → Vendor (find or create inline) → Asset (find or create inline) → Review & Submit; vendor/asset created on final submit only; auto-scan checkbox (defaults true)
- ✅ Request detail page (`/requests/[id]`): main content (header, vendor card, asset card, SecurityIntelPanel, assessments by vendor, history timeline) + right sidebar (status advance, assign, approve/reject with inline comment form, quick links)
- ✅ `SecurityIntelPanel` modified: optional `onScan?: () => Promise<void>` prop overrides the scan trigger (used by request detail to call rescan endpoint instead of direct asset scan)
```

- [ ] **Step 2: Add to Known Issues & Decisions**

Append to the Known Issues & Decisions section:

```markdown
- **Application Request criticality is a separate enum** — `applicationrequestcriticality` PostgreSQL enum uses the same values as `vendorcriticality` (Low/Medium/High/Critical) but is an independent type. This is intentional: if vendor criticality values change in the future, request criticality stays stable. Do not combine these enums.
- **`changed_by` is caller-provided string** — all status changes, approvals, and rejections accept `changed_by: str` in the request body. The frontend currently sends `"System"` as a placeholder. This field is ready for real auth when the user management module is added.
- **Wizard creates vendor/asset on final submit only** — no intermediate API calls until Step 4. If the user abandons the wizard after entering new vendor/asset details, no orphaned records are created.
- **Kanban fetches all requests (limit 200)** — the board calls `GET /api/v1/application-requests?limit=200` with no status filter and groups client-side. Increase the limit or add server-side pagination if the dataset grows beyond a few hundred requests.
- **`last_status_changed_at` is the source of truth for "days in stage"** — updated atomically with every status change via `PUT /status`, `POST /approve`, `POST /reject`, and on auto-scan creation. The Kanban uses this field to avoid N+1 history queries per card.
- **Assessments on detail page are vendor-scoped** — there is no direct `request_id → assessment` FK. The detail page shows assessments filtered by `vendor_id`. This is intentional and labeled "Assessments for this vendor" in the UI.
- **SecurityIntelPanel `onScan` prop** — optional override for the scan trigger. When provided, it replaces `triggerSecurityScan(assetId)` inside the panel's "Scan All Sources" button. Used by the request detail page to call `rescanRequest(id)` instead of the direct asset scan endpoint.
- **Scan auto-advance only on creation** — `run_request_scan` auto-advances status from `security_scan → assessment` after the scan completes. Manual rescans (via the Re-scan button on the detail page) also auto-advance via the same wrapper. If a user manually advances past `security_scan` before the scan completes, the auto-advance is skipped (status guard: `if req.status == "security_scan"`).
```

- [ ] **Step 3: Commit**

```bash
git add agent_handoff_guide.md
git commit -m "docs: update handoff guide with Application Request Workflow build status"
```

---

## Self-Review Checklist

Spec coverage verification:

| Spec requirement | Task that covers it |
|---|---|
| `application_requests` table with all fields | Task 1 (migration), Task 2 (model) |
| `application_request_history` table | Task 1 (migration), Task 2 (model) |
| GET/POST/PUT list and detail endpoints | Task 5 (router) |
| `PUT /{id}/status` with history logging | Task 5 |
| `POST /{id}/approve` + `POST /{id}/reject` | Task 5 |
| `POST /{id}/rescan` | Task 5 |
| `GET /{id}/history` | Task 5 |
| Auto-scan on creation if vendor+asset present | Task 5 (create endpoint), Task 4 (scan service) |
| Status auto-advances scan→assessment after scan | Task 4 (scan service) |
| 4-step wizard with progress indicator | Task 10 |
| Step 1: all request detail fields + ServiceNow | Task 10 (Step1 component) |
| Step 2: VendorCombobox + inline create + info card | Task 10 (Step2 component) |
| Step 3: asset search + inline create | Task 10 (Step3 component) |
| Step 4: review summary + auto-scan checkbox | Task 10 (Step4 component) |
| Wizard submit: vendor→asset→request sequence | Task 10 (submit function) |
| Kanban 6-column board | Task 9 |
| Cards: title, requester, criticality, assigned, days, scan badge | Task 9 (RequestCard) |
| Filter bar: search, criticality, assigned to | Task 9 |
| "New Request" button | Task 9 |
| Request detail: header, vendor, asset, panel, assessments, history | Task 11 |
| Sidebar: assigned to, approver inline editable | Task 11 (InlineEdit) |
| Approve/reject with comment inline form | Task 11 |
| Advance to next stage button | Task 11 |
| "Requests" nav item with badge | Task 8 |
| Badge counts new+review requests | Task 8 |
| SecurityIntelPanel reuse on detail page | Task 11 |
| Re-scan button calls rescan endpoint | Task 11 (handleRescan) |
| Update agent_handoff_guide.md | Task 12 |
