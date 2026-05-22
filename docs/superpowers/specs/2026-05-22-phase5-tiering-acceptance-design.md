# Design: Phase 5 — Auto-Tiering + Acceptance-Criteria

**Date:** 2026-05-22  
**Status:** Ready for Implementation  
**Scope:** Two independent, reusable services for vendor risk tiering and assessment acceptance evaluation.

---

## Context

Vendor-OSINT checks produce scores and findings. Asset security scans produce CVEs and risks. We now need to:
1. Automatically determine a vendor's risk tier (1–4) based on vendor criticality and asset data classification
2. Automatically evaluate whether a completed assessment should be accepted (pass), needs review, or should be rejected based on OSINT findings, KEV matches, and sanctions

Both decisions need audit trails for compliance.

---

## Requirements

- **Tiering:** Determine tier from 4×4 matrix (Vendor Criticality × Asset Data Classification)
- **Acceptance Criteria:** Evaluate OSINT-Score + KEV + Sanctions → pass | review | reject via rule engine
- **Config-driven:** Both use YAML configs, versionable and reviewable
- **Audit Trail:** Separate tables track _who_ determined what, _when_, and _why_
- **Modular:** Services callable from OSINT scans, request workflows, assessment completion, or API endpoints
- **Testable:** Each service independently unit-testable

---

## Architecture

### Services

**`backend/app/services/tiering.py`**
- `determine_tier(vendor: Vendor, asset: Asset | None) -> int`
  - Loads 4×4 matrix from `config/tiering-matrix.yaml`
  - Returns tier 1–4
  - If no asset provided, uses vendor criticality alone (conservative)

**`backend/app/services/acceptance_criteria.py`**
- `evaluate_acceptance(osint_score: float, kev_match: bool, sanction_match: bool, tier: int | None) -> str`
  - Loads rules from `config/acceptance-criteria.yaml`
  - Evaluates rules in order, first match wins (early exit)
  - Returns "pass" | "review" | "reject"

### Data Models

**`VendorTierAssignment` (new table)**
```python
class VendorTierAssignment(Base):
    __tablename__ = "vendor_tier_assignments"
    
    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    vendor_id: Mapped[int] = mapped_column(ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True)
    asset_id: Mapped[int | None] = mapped_column(ForeignKey("assets.id", ondelete="SET NULL"), index=True)
    tier: Mapped[int] = mapped_column(nullable=False)  # 1-4
    determined_by: Mapped[str] = mapped_column(String(50), nullable=False)  # osint_scan | request_flow | manual | api
    notes: Mapped[str | None] = mapped_column(Text)
    evaluated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
```

**`AssessmentAcceptance` (new table)**
```python
class AssessmentAcceptance(Base):
    __tablename__ = "assessment_acceptances"
    
    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    assessment_id: Mapped[int] = mapped_column(ForeignKey("assessments.id", ondelete="CASCADE"), nullable=False, index=True)
    result: Mapped[str] = mapped_column(String(20), nullable=False)  # pass | review | reject
    matched_rules: Mapped[list | None] = mapped_column(JSONB)  # ["rule_id_1", "rule_id_2"]
    evaluated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
```

### Config Files

**`config/tiering-matrix.yaml`**
```yaml
# 4×4 Lookup Table: Vendor Criticality × Asset Data Classification
# Determines risk tier (1-4) based on impact of compromise
# Tier 1: Low risk, Tier 4: Critical risk
tiers:
  Low:
    Public: 1
    Internal: 1
    Confidential: 2
    Restricted: 3
  Medium:
    Public: 1
    Internal: 2
    Confidential: 3
    Restricted: 4
  High:
    Public: 2
    Internal: 3
    Confidential: 4
    Restricted: 4
  Critical:
    Public: 3
    Internal: 4
    Confidential: 4
    Restricted: 4
```

**`config/acceptance-criteria.yaml`**
```yaml
# Rule-based acceptance evaluation
# Inputs: osint_score (0-100), kev_match (bool), sanction_match (bool), tier (1-4)
# Rules evaluated top-to-bottom, first match wins
# Output: pass | review | reject
rules:
  - id: "kev_automatic_reject"
    description: "Known Exploited Vulnerability detected"
    condition: "kev_match == true"
    result: "reject"
    
  - id: "sanction_automatic_reject"
    description: "Vendor matches sanctions list"
    condition: "sanction_match == true"
    result: "reject"
    
  - id: "tier4_low_osint_review"
    description: "Tier 4 vendor with low OSINT confidence"
    condition: "tier == 4 and osint_score < 50"
    result: "review"
    
  - id: "osint_failing_score"
    description: "OSINT score below threshold"
    condition: "osint_score < 40"
    result: "review"
    
  - id: "osint_good_score"
    description: "OSINT score acceptable"
    condition: "osint_score >= 70"
    result: "pass"
    
  - id: "default_review"
    description: "No specific criteria matched, manual review recommended"
    condition: "true"
    result: "review"
```

---

## Integration Points

1. **OSINT Bulk Scan** (`POST /vendors/osint-scan/bulk`)
   - After scan completes → call `determine_tier()` → save to `VendorTierAssignment`

2. **Application Request Workflow**
   - New request for vendor → call `determine_tier()` → determines assessment type/scope

3. **Assessment Completion**
   - Assessment marked completed → extract OSINT-Score + KEV + Sanction flags → call `evaluate_acceptance()` → save to `AssessmentAcceptance`

4. **Manual Re-evaluation (API)**
   - `POST /vendors/{id}/re-evaluate-tier` → `determine_tier()` + save
   - `POST /assessments/{id}/evaluate-acceptance` → `evaluate_acceptance()` + save

---

## Error Handling

| Scenario | Behavior |
|----------|----------|
| Config file missing/invalid | Startup error, fail fast |
| Vendor not found | 404 to caller |
| Asset not found | Use vendor criticality alone |
| Assessment not found | 404 to caller |
| Rule evaluation fails (syntax error) | Log warning, default to "review" |
| OSINT-Score not available | Use 0 (most conservative) or skip that condition |

---

## Testing Strategy

**Unit Tests:**
- Tiering matrix: all 16 vendor-criticality × asset-classification combinations
- Acceptance rules: each rule condition with matching/non-matching inputs
- Config loading: valid/invalid YAML handled correctly

**Integration Tests:**
- Create vendor + asset, call `determine_tier()`, verify `VendorTierAssignment` record
- Create assessment with OSINT data, call `evaluate_acceptance()`, verify result

**Manual Verification:**
- Bulk OSINT scan → tier auto-assigned
- Assessment completion → acceptance result determined

---

## Dependencies

- New: `pyyaml` (already likely present for config)
- Existing: SQLAlchemy, Pydantic

---

## Deliverables

1. Models: `VendorTierAssignment`, `AssessmentAcceptance` + Alembic migration
2. Services: `tiering.py`, `acceptance_criteria.py`
3. Configs: `tiering-matrix.yaml`, `acceptance-criteria.yaml`
4. Schemas: Request/response Pydantic schemas for API endpoints
5. Endpoints: `POST /vendors/{id}/re-evaluate-tier`, `POST /assessments/{id}/evaluate-acceptance`
6. Tests: Unit + integration tests for both services
7. Integration: Update OSINT bulk scan, assessment completion workflows to call new services

---

## Success Criteria

- [x] Design approved
- [ ] All 16 tiering combinations testable
- [ ] All acceptance rules evaluate correctly
- [ ] Configs load without error at startup
- [ ] Audit trail records created for each evaluation
- [ ] Integration with OSINT + assessment workflows verified
