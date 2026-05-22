"""Shared helpers for vendor OSINT connectors."""
from __future__ import annotations

from urllib.parse import urlparse


def extract_domain(website: str | None) -> str | None:
    """Parse a bare domain from a vendor website value (handles missing scheme)."""
    if not website:
        return None
    raw = website.strip()
    if "://" not in raw:
        raw = "https://" + raw
    try:
        parsed = urlparse(raw)
        netloc = parsed.netloc or parsed.path
        domain = netloc.split("/")[0].split(":")[0]
        if domain.startswith("www."):
            domain = domain[4:]
        return domain or None
    except Exception:
        return None
