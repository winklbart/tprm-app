"""DNS / email-security posture (SPF, DMARC, DKIM-ish, MX) via dnspython."""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.models.vendor import Vendor
from app.services.vendor_osint.util import extract_domain


def _txt_records(resolver, name: str) -> list[str]:
    try:
        answers = resolver.resolve(name, "TXT")
        out = []
        for rdata in answers:
            out.append(b"".join(rdata.strings).decode("utf-8", "ignore"))
        return out
    except Exception:
        return []


def run(db: Session, vendor: Vendor) -> dict:
    domain = extract_domain(vendor.website)
    if not domain:
        return {"skipped": True, "reason": "Vendor has no usable website/domain"}

    try:
        import dns.resolver
    except Exception:
        return {"skipped": True, "reason": "dnspython not installed"}

    resolver = dns.resolver.Resolver()
    resolver.lifetime = 10
    resolver.timeout = 5

    # MX
    mx_hosts: list[str] = []
    try:
        for rdata in resolver.resolve(domain, "MX"):
            mx_hosts.append(str(rdata.exchange).rstrip("."))
    except Exception:
        pass

    # SPF (TXT on apex)
    txt = _txt_records(resolver, domain)
    spf = next((t for t in txt if t.lower().startswith("v=spf1")), None)

    # DMARC
    dmarc_txt = _txt_records(resolver, f"_dmarc.{domain}")
    dmarc = next((t for t in dmarc_txt if t.lower().startswith("v=dmarc1")), None)
    dmarc_policy = None
    if dmarc:
        for part in dmarc.split(";"):
            part = part.strip()
            if part.lower().startswith("p="):
                dmarc_policy = part[2:].strip()

    findings = []
    if not spf:
        findings.append("No SPF record found")
    if not dmarc:
        findings.append("No DMARC record found")
    elif dmarc_policy in (None, "none"):
        findings.append(f"Weak DMARC policy (p={dmarc_policy})")

    return {
        "domain": domain,
        "mx_hosts": mx_hosts,
        "has_spf": bool(spf),
        "spf": spf,
        "has_dmarc": bool(dmarc),
        "dmarc_policy": dmarc_policy,
        "findings": findings,
    }
