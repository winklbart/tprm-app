"""Orchestrates vendor-level OSINT scans (mirrors security_intel.orchestrator)."""
from __future__ import annotations

import logging
from datetime import datetime

from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models.asset import Asset
from app.models.vendor import Vendor
from app.models.vendor_osint import VendorOSINTResult, VendorOSINTSnapshot
from app.models.vendor_tier_assignment import VendorTierAssignment
from app.services.vendor_osint import ai_osint, crtsh, dns_check, hibp, sanctions, tls_headers
from app.services.tiering import determine_tier

logger = logging.getLogger(__name__)

# ai_osint runs last because it synthesizes the other sources.
SOURCE_FNS = {
    "hibp": hibp.run,
    "crtsh": crtsh.run,
    "dns": dns_check.run,
    "tls_headers": tls_headers.run,
    "sanctions": sanctions.run,
    "ai_osint": ai_osint.run,
}
SOURCES = list(SOURCE_FNS.keys())


def create_pending_results(db: Session, vendor_id: int) -> None:
    for source in SOURCES:
        existing = (
            db.query(VendorOSINTResult)
            .filter(VendorOSINTResult.vendor_id == vendor_id, VendorOSINTResult.source == source)
            .first()
        )
        if existing:
            existing.status = "pending"
            existing.results = None
            existing.error = None
            existing.scanned_at = None
        else:
            db.add(VendorOSINTResult(vendor_id=vendor_id, source=source, status="pending"))
    db.commit()


def _run_one(db: Session, vendor: Vendor, source: str, fn) -> None:
    record = (
        db.query(VendorOSINTResult)
        .filter(VendorOSINTResult.vendor_id == vendor.id, VendorOSINTResult.source == source)
        .first()
    )
    if not record:
        return

    record.status = "running"
    db.commit()

    try:
        data = fn(db, vendor)
        record.status = "completed"
        record.results = data
    except Exception as exc:
        record.status = "failed"
        record.error = str(exc)[:500]

    record.scanned_at = datetime.utcnow()
    db.commit()


def _write_snapshot(db: Session, vendor_id: int) -> None:
    results = db.query(VendorOSINTResult).filter(VendorOSINTResult.vendor_id == vendor_id).all()
    by_source = {r.source: (r.results or {}) for r in results if r.status == "completed"}
    ai = by_source.get("ai_osint", {})

    overall = ai.get("overall_score") if isinstance(ai, dict) else None

    summary = {
        "summary": ai.get("summary") if isinstance(ai, dict) else None,
        "findings": ai.get("findings", []) if isinstance(ai, dict) else [],
        "suggested_risks": ai.get("suggested_risks", []) if isinstance(ai, dict) else [],
        "enrichment": ai.get("enrichment", []) if isinstance(ai, dict) else [],
        "sources": {s: ("completed" if s in by_source else "n/a") for s in SOURCES},
    }
    db.add(VendorOSINTSnapshot(vendor_id=vendor_id, overall_score=overall, summary=summary))
    db.commit()


def run_full_scan(vendor_id: int) -> None:
    """Background task entry point. Creates its own DB session."""
    db: Session = SessionLocal()
    try:
        vendor = db.get(Vendor, vendor_id)
        if not vendor:
            return
        for source in SOURCES:
            _run_one(db, vendor, source, SOURCE_FNS[source])
        _write_snapshot(db, vendor_id)

        # After all OSINT scans complete, determine tier for each vendor
        logger.info("Determining tiers for scanned vendors...")
        try:
            asset = db.query(Asset).filter(Asset.vendor_id == vendor.id).first()
            tier = determine_tier(vendor, asset)

            assignment = VendorTierAssignment(
                vendor_id=vendor.id,
                asset_id=asset.id if asset else None,
                tier=tier,
                determined_by="osint_scan",
                evaluated_at=datetime.utcnow(),
            )
            db.add(assignment)
            logger.debug(f"Assigned Tier {tier} to vendor {vendor.id}")
        except Exception as e:
            logger.error(f"Failed to determine tier for vendor {vendor.id}: {e}")

        db.commit()
        logger.info("Tier determination complete")
    finally:
        db.close()
