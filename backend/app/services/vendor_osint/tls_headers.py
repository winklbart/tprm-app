"""HTTP security-header posture (free, no API key)."""
from __future__ import annotations

import httpx
from sqlalchemy.orm import Session

from app.models.vendor import Vendor
from app.services.vendor_osint.util import extract_domain

SECURITY_HEADERS = [
    "strict-transport-security",
    "content-security-policy",
    "x-frame-options",
    "x-content-type-options",
    "referrer-policy",
    "permissions-policy",
]


def run(db: Session, vendor: Vendor) -> dict:
    domain = extract_domain(vendor.website)
    if not domain:
        return {"skipped": True, "reason": "Vendor has no usable website/domain"}

    url = f"https://{domain}"
    try:
        resp = httpx.get(
            url,
            headers={"user-agent": "TPRMHub"},
            timeout=20,
            follow_redirects=True,
        )
    except Exception as exc:
        return {"domain": domain, "reachable": False, "error": str(exc)}

    headers = {k.lower(): v for k, v in resp.headers.items()}
    present = {h: headers.get(h) for h in SECURITY_HEADERS if h in headers}
    missing = [h for h in SECURITY_HEADERS if h not in headers]

    findings = []
    if "strict-transport-security" not in headers:
        findings.append("Missing HSTS header")
    if "content-security-policy" not in headers:
        findings.append("Missing Content-Security-Policy header")

    return {
        "domain": domain,
        "reachable": True,
        "https": str(resp.url).startswith("https://"),
        "status_code": resp.status_code,
        "present_headers": present,
        "missing_headers": missing,
        "findings": findings,
    }
