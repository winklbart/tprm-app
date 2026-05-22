"""Claude-based OSINT synthesis + enrichment, augmented with web search."""
from __future__ import annotations

import json

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.vendor import Vendor
from app.models.vendor_osint import VendorOSINTResult

# Vendor fields the enrichment layer may propose values for.
ENRICHABLE_FIELDS = ["country", "website", "category", "primary_contact_name", "primary_contact_email"]


def _build_prompt(vendor: Vendor, prior: list[VendorOSINTResult]) -> str:
    source_lines = []
    for r in prior:
        if r.source == "ai_osint" or r.status != "completed" or not r.results:
            continue
        res = r.results
        if res.get("skipped"):
            source_lines.append(f"{r.source}: skipped ({res.get('reason')})")
        else:
            source_lines.append(f"{r.source}: {json.dumps(res)[:600]}")

    existing = {f: getattr(vendor, f, None) for f in ENRICHABLE_FIELDS}
    missing = [f for f, v in existing.items() if not v]

    return f"""You are a third-party risk analyst performing an OSINT review of a vendor.

Vendor: {vendor.name}
Known data: {json.dumps(existing)}
Missing/empty fields to try to complete: {missing or "none"}

Structured OSINT signals already collected:
{chr(10).join(source_lines) or "None available."}

Use web search to investigate the vendor's reputation, ownership, recent data
breaches or security incidents, adverse media, and geopolitical/country risk.
Then return ONLY valid JSON (no markdown, no prose) in exactly this shape:
{{
  "overall_score": <integer 0-100, higher = riskier>,
  "summary": "<3-5 sentence OSINT risk summary>",
  "findings": [
    {{"severity": "Critical|High|Medium|Low", "title": "<short>", "description": "<detail>", "source": "<where this came from>"}}
  ],
  "suggested_risks": [
    {{"category": "Data Privacy|Operational|Financial|Compliance|Reputational", "title": "<risk>", "likelihood": <1-5>, "impact": <1-5>}}
  ],
  "enrichment": [
    {{"field": "<one of {ENRICHABLE_FIELDS}>", "value": "<proposed value>", "confidence": <0.0-1.0>, "source": "<evidence>"}}
  ]
}}
Only include enrichment entries for fields you can support with evidence; prefer the missing fields."""


def run(db: Session, vendor: Vendor) -> dict:
    if not settings.anthropic_api_key:
        return {"skipped": True, "reason": "ANTHROPIC_API_KEY not configured"}

    prior = db.query(VendorOSINTResult).filter(VendorOSINTResult.vendor_id == vendor.id).all()
    prompt = _build_prompt(vendor, prior)

    raw = ""
    try:
        import anthropic

        client = anthropic.Anthropic(api_key=settings.anthropic_api_key)
        message = client.messages.create(
            model="claude-sonnet-4-6",
            max_tokens=3000,
            tools=[{"type": "web_search_20250305", "name": "web_search", "max_uses": 5}],
            messages=[{"role": "user", "content": prompt}],
        )
        # Concatenate all text blocks of the final assistant message.
        raw = "".join(
            block.text for block in message.content if getattr(block, "type", None) == "text"
        ).strip()

        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
            raw = raw.strip()
        # Be defensive: grab the outermost JSON object.
        start, end = raw.find("{"), raw.rfind("}")
        if start != -1 and end != -1:
            raw = raw[start : end + 1]

        result = json.loads(raw)
    except json.JSONDecodeError as exc:
        return {"error": f"Claude returned non-JSON: {exc}", "raw": raw[:500]}
    except Exception as exc:
        return {"error": str(exc)}

    # Keep only valid enrichment fields.
    if isinstance(result.get("enrichment"), list):
        result["enrichment"] = [
            e for e in result["enrichment"]
            if isinstance(e, dict) and e.get("field") in ENRICHABLE_FIELDS and e.get("value")
        ]
    return result
