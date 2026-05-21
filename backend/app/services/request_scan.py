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
