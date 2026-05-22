"""HaveIBeenPwned domain breach check (vendor-level)."""
from __future__ import annotations

import httpx
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.vendor import Vendor
from app.services.vendor_osint.util import extract_domain


def run(db: Session, vendor: Vendor) -> dict:
    api_key = settings.hibp_api_key
    if not api_key:
        return {"skipped": True, "reason": "HIBP_API_KEY not configured"}

    domain = extract_domain(vendor.website)
    if not domain:
        return {"skipped": True, "reason": "Vendor has no usable website/domain"}

    try:
        resp = httpx.get(
            f"https://haveibeenpwned.com/api/v3/breacheddomain/{domain}",
            headers={"hibp-api-key": api_key, "user-agent": "TPRMHub"},
            timeout=30,
        )
    except Exception as exc:
        return {"error": str(exc), "domain": domain, "breaches": []}

    if resp.status_code == 404:
        return {"domain": domain, "breaches": [], "total": 0}
    if resp.status_code == 401:
        return {"error": "Invalid HIBP API key", "domain": domain, "breaches": []}
    if not resp.is_success:
        return {"error": f"HIBP API error {resp.status_code}", "domain": domain, "breaches": []}

    data = resp.json()
    breaches = []
    for breach_name, emails in (data.items() if isinstance(data, dict) else []):
        count = len(emails) if isinstance(emails, list) else 1
        breaches.append({"name": breach_name, "email_count": count})

    return {"domain": domain, "breaches": breaches, "total": len(breaches)}
