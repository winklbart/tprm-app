"""Vendor data enrichment derived from the latest OSINT run (Phase 3b)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog
from app.models.vendor import Vendor
from app.models.vendor_osint import VendorOSINTResult
from app.services.vendor_osint.ai_osint import ENRICHABLE_FIELDS


def get_suggestions(db: Session, vendor: Vendor) -> list[dict]:
    """Return enrichment candidates from the latest ai_osint result.

    Each suggestion is annotated with the current value and whether the field
    is currently empty (so the UI can prioritise filling gaps).
    """
    record = (
        db.query(VendorOSINTResult)
        .filter(VendorOSINTResult.vendor_id == vendor.id, VendorOSINTResult.source == "ai_osint")
        .first()
    )
    if not record or record.status != "completed" or not record.results:
        return []

    suggestions = []
    for entry in record.results.get("enrichment", []) or []:
        field = entry.get("field")
        value = entry.get("value")
        if field not in ENRICHABLE_FIELDS or not value:
            continue
        current = getattr(vendor, field, None)
        suggestions.append(
            {
                "field": field,
                "value": value,
                "current_value": current,
                "is_empty": not current,
                "confidence": entry.get("confidence"),
                "source": entry.get("source"),
            }
        )
    return suggestions


def apply_enrichment(db: Session, vendor: Vendor, fields: dict[str, str], changed_by: str = "osint-enrichment") -> dict:
    """Apply selected field values to the vendor and write an audit log entry."""
    applied: dict[str, dict] = {}
    for field, value in fields.items():
        if field not in ENRICHABLE_FIELDS or value in (None, ""):
            continue
        old = getattr(vendor, field, None)
        if old == value:
            continue
        setattr(vendor, field, value)
        applied[field] = {"from": old, "to": value}

    if not applied:
        return {"applied": {}}

    vendor.updated_at = datetime.utcnow()
    db.add(
        AuditLog(
            entity_type="Vendor",
            entity_id=vendor.id,
            action="Update",
            changed_by=changed_by,
            changes=applied,
        )
    )
    db.commit()
    db.refresh(vendor)
    return {"applied": applied}
