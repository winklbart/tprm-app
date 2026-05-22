"""Sanctions / PEP screening via the OpenSanctions match API."""
from __future__ import annotations

import httpx
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.vendor import Vendor


def run(db: Session, vendor: Vendor) -> dict:
    if not vendor.name:
        return {"skipped": True, "reason": "Vendor has no name"}

    properties: dict = {"name": [vendor.name]}
    if vendor.country:
        properties["country"] = [vendor.country]

    payload = {"queries": {"q1": {"schema": "Company", "properties": properties}}}
    headers = {"user-agent": "TPRMHub", "content-type": "application/json"}
    if settings.opensanctions_api_key:
        headers["Authorization"] = f"ApiKey {settings.opensanctions_api_key}"

    try:
        resp = httpx.post(
            "https://api.opensanctions.org/match/default",
            json=payload,
            headers=headers,
            timeout=30,
        )
    except Exception as exc:
        return {"error": str(exc), "matches": []}

    if resp.status_code == 401:
        return {"error": "OpenSanctions auth failed", "matches": []}
    if not resp.is_success:
        return {"error": f"OpenSanctions error {resp.status_code}", "matches": []}

    try:
        data = resp.json()
    except Exception:
        return {"error": "OpenSanctions returned non-JSON", "matches": []}

    results = (data.get("responses", {}).get("q1", {}) or {}).get("results", [])
    matches = []
    for r in results:
        matches.append(
            {
                "name": r.get("caption"),
                "schema": r.get("schema"),
                "score": r.get("score"),
                "match": r.get("match", False),
                "datasets": r.get("datasets", [])[:10],
                "topics": (r.get("properties", {}) or {}).get("topics", []),
            }
        )

    strong = [m for m in matches if m.get("match")]
    return {
        "query": {"name": vendor.name, "country": vendor.country},
        "matches": matches[:20],
        "total": len(matches),
        "strong_matches": len(strong),
    }
