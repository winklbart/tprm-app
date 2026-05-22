"""Certificate Transparency lookup via crt.sh (free, no API key)."""
from __future__ import annotations

import httpx
from sqlalchemy.orm import Session

from app.models.vendor import Vendor
from app.services.vendor_osint.util import extract_domain


def run(db: Session, vendor: Vendor) -> dict:
    domain = extract_domain(vendor.website)
    if not domain:
        return {"skipped": True, "reason": "Vendor has no usable website/domain"}

    try:
        resp = httpx.get(
            "https://crt.sh/",
            params={"q": f"%.{domain}", "output": "json"},
            headers={"user-agent": "TPRMHub"},
            timeout=45,
        )
    except Exception as exc:
        return {"error": str(exc), "domain": domain, "subdomains": []}

    if not resp.is_success:
        return {"error": f"crt.sh error {resp.status_code}", "domain": domain, "subdomains": []}

    try:
        rows = resp.json()
    except Exception:
        return {"error": "crt.sh returned non-JSON", "domain": domain, "subdomains": []}

    subdomains: set[str] = set()
    issuers: set[str] = set()
    for row in rows if isinstance(rows, list) else []:
        for name in (row.get("name_value", "") or "").splitlines():
            name = name.strip().lstrip("*.").lower()
            if name and domain in name:
                subdomains.add(name)
        issuer = (row.get("issuer_name", "") or "").strip()
        if issuer:
            issuers.add(issuer)

    return {
        "domain": domain,
        "subdomains": sorted(subdomains)[:200],
        "subdomain_count": len(subdomains),
        "issuers": sorted(issuers)[:50],
        "certificate_count": len(rows) if isinstance(rows, list) else 0,
    }
