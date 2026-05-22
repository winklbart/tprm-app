"""Vendor OSINT endpoints (scan, status, roll-up, enrichment, bulk)."""
import time

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.vendor import Vendor
from app.models.vendor_osint import VendorOSINTResult, VendorOSINTSnapshot
from app.schemas.vendor_osint import (
    ApplyEnrichmentPayload,
    BulkScanResult,
    EnrichmentSuggestion,
    OSINTResultRead,
    OSINTRollup,
    OSINTSnapshotRead,
)
from app.services.vendor_osint import enrichment
from app.services.vendor_osint.orchestrator import (
    SOURCES,
    create_pending_results,
    run_full_scan,
)

router = APIRouter(prefix="/vendors", tags=["osint"])


@router.post("/{vendor_id}/osint-scan", status_code=202)
async def trigger_osint_scan(
    vendor_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    vendor = db.get(Vendor, vendor_id)
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")

    create_pending_results(db, vendor_id)

    async def _bg():
        await run_in_threadpool(run_full_scan, vendor_id)

    background_tasks.add_task(_bg)
    return {"message": "OSINT scan started", "vendor_id": vendor_id, "sources": SOURCES}


@router.get("/{vendor_id}/osint-scan/status", response_model=list[OSINTResultRead])
def get_osint_status(vendor_id: int, db: Session = Depends(get_db)):
    vendor = db.get(Vendor, vendor_id)
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    return (
        db.query(VendorOSINTResult)
        .filter(VendorOSINTResult.vendor_id == vendor_id)
        .all()
    )


@router.get("/{vendor_id}/osint", response_model=OSINTRollup)
def get_osint_rollup(vendor_id: int, db: Session = Depends(get_db)):
    vendor = db.get(Vendor, vendor_id)
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")

    snapshot = (
        db.query(VendorOSINTSnapshot)
        .filter(VendorOSINTSnapshot.vendor_id == vendor_id)
        .order_by(VendorOSINTSnapshot.created_at.desc())
        .first()
    )
    results = (
        db.query(VendorOSINTResult)
        .filter(VendorOSINTResult.vendor_id == vendor_id)
        .all()
    )
    return OSINTRollup(
        vendor_id=vendor_id,
        latest_snapshot=OSINTSnapshotRead.model_validate(snapshot) if snapshot else None,
        results=[OSINTResultRead.model_validate(r) for r in results],
    )


@router.get("/{vendor_id}/enrichment-suggestions", response_model=list[EnrichmentSuggestion])
def get_enrichment_suggestions(vendor_id: int, db: Session = Depends(get_db)):
    vendor = db.get(Vendor, vendor_id)
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    return enrichment.get_suggestions(db, vendor)


@router.post("/{vendor_id}/apply-enrichment")
def apply_enrichment(vendor_id: int, payload: ApplyEnrichmentPayload, db: Session = Depends(get_db)):
    vendor = db.get(Vendor, vendor_id)
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    return enrichment.apply_enrichment(
        db, vendor, payload.fields, changed_by=payload.changed_by or "osint-enrichment"
    )


def _run_bulk(vendor_ids: list[int]) -> None:
    """Throttled sequential scan of many vendors (respects free-API rate limits)."""
    for i, vid in enumerate(vendor_ids):
        run_full_scan(vid)
        if i < len(vendor_ids) - 1:
            time.sleep(2)


@router.post("/osint-scan/bulk", status_code=202, response_model=BulkScanResult)
async def trigger_bulk_osint_scan(
    background_tasks: BackgroundTasks,
    only_unchecked: bool = Query(True, description="Only scan vendors never checked before (no snapshot)"),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    q = db.query(Vendor.id)
    if only_unchecked:
        checked = db.query(VendorOSINTSnapshot.vendor_id).distinct().subquery()
        q = q.filter(Vendor.id.notin_(db.query(checked.c.vendor_id)))
    vendor_ids = [row[0] for row in q.order_by(Vendor.id).limit(limit).all()]

    for vid in vendor_ids:
        create_pending_results(db, vid)

    async def _bg():
        await run_in_threadpool(_run_bulk, vendor_ids)

    if vendor_ids:
        background_tasks.add_task(_bg)

    return BulkScanResult(
        message="Bulk OSINT scan started" if vendor_ids else "No matching vendors",
        vendor_ids=vendor_ids,
        count=len(vendor_ids),
    )
