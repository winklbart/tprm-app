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
from app.services.request_scan import run_request_scan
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

    updates = payload.model_dump(exclude_unset=True)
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
    if req.status in ("approved", "rejected"):
        raise HTTPException(status_code=409, detail=f"Cannot approve a request with status '{req.status}'")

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
    if req.status in ("approved", "rejected"):
        raise HTTPException(status_code=409, detail=f"Cannot reject a request with status '{req.status}'")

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
