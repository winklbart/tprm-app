# Application Request Workflow — Design Spec

**Date:** 2026-05-21
**Status:** Approved

---

## Overview

Adds a "New Application Request" module as the primary intake workflow for the TPRM Hub. When a team needs to onboard new software, they file an Application Request that moves through a six-stage Kanban workflow: New Request → Vendor Check → Security Scan → Assessment → Review → Approved/Rejected. The request ties together a vendor, an asset (software), automated security scanning, and assessments into a single traceable record.

---

## Architecture

### Layer summary

| Layer | What changes |
|---|---|
| Database | New Alembic migration `0006_application_requests.py`: 2 tables, 2 new enums |
| Backend model | `backend/app/models/application_request.py` — 2 SQLAlchemy classes |
| Backend schemas | `backend/app/schemas/application_request.py` — Create/Update/Read/Detail/History |
| Backend router | `backend/app/api/v1/application_requests.py` — 9 endpoints |
| Backend service | `backend/app/services/request_scan.py` — scan wrapper for request context |
| Backend main | Register new router in `main.py` |
| Frontend types | Add `ApplicationRequest`, `ApplicationRequestDetail`, `RequestHistory`, `RequestFilters` to `types.ts` |
| Frontend API | Add all request API functions to `api.ts` |
| Frontend pages | `/requests` (Kanban), `/requests/new` (wizard), `/requests/[id]` (detail) |
| Frontend nav | `Sidebar.tsx` — add "Requests" item with badge |

---

## Database

### Migration file: `0006_application_requests.py`

**New PostgreSQL enums:**

```
applicationrequeststatus: new | vendor_check | security_scan | assessment | review | approved | rejected
applicationrequestcriticality: Low | Medium | High | Critical
```

**Table: `application_requests`**

| Column | Type | Notes |
|---|---|---|
| id | SERIAL PK | |
| title | VARCHAR(500) NOT NULL | |
| description | TEXT | |
| requester_name | VARCHAR(255) NOT NULL | |
| requester_email | VARCHAR(255) NOT NULL | |
| business_justification | TEXT | |
| servicenow_reference | VARCHAR(255) | Optional; labeled "ServiceNow Ticket ID" in UI |
| criticality | `applicationrequestcriticality` NOT NULL | |
| status | `applicationrequeststatus` NOT NULL | Default: `new` |
| vendor_id | INT FK → vendors(id) SET NULL | Nullable |
| asset_id | INT FK → assets(id) SET NULL | Nullable |
| assigned_to | VARCHAR(255) | |
| approver | VARCHAR(255) | |
| approval_comment | TEXT | Used for both approval comment and rejection reason |
| approved_at | TIMESTAMP | Set on approve |
| rejected_at | TIMESTAMP | Set on reject |
| last_status_changed_at | TIMESTAMP | Updated on every status change (used for "days in stage" on Kanban) |
| created_at | TIMESTAMP NOT NULL | server_default=func.now() |
| updated_at | TIMESTAMP NOT NULL | server_default=func.now(), onupdate |

Indexes: `status`, `vendor_id`, `asset_id`.

**Table: `application_request_history`**

| Column | Type | Notes |
|---|---|---|
| id | SERIAL PK | |
| request_id | INT FK → application_requests(id) CASCADE DELETE | |
| from_status | VARCHAR(50) | Nullable for initial creation entry |
| to_status | VARCHAR(50) NOT NULL | |
| changed_by | VARCHAR(255) NOT NULL | Caller-provided string |
| comment | TEXT | |
| created_at | TIMESTAMP NOT NULL | server_default=func.now() |

Index: `request_id`.

---

## Backend

### Model (`backend/app/models/application_request.py`)

Two SQLAlchemy classes: `ApplicationRequest` and `ApplicationRequestHistory`. Follow same patterns as `Assessment` model. Enum types defined as module-level `Enum(...)` instances.

### Schemas (`backend/app/schemas/application_request.py`)

- `ApplicationRequestCreate` — all required fields + optional fields + `auto_scan: bool = True`
- `ApplicationRequestUpdate` — all fields optional (no status); used by `PUT /{id}`
- `StatusChangePayload` — `to_status: str`, `changed_by: str`, `comment: str | None`
- `ApprovePayload` — `approver: str`, `changed_by: str`, `comment: str | None`
- `RejectPayload` — `reason: str`, `changed_by: str`
- `HistoryRead` — all history columns; `model_config = {"from_attributes": True}`
- `ApplicationRequestRead` — all request columns; `model_config = {"from_attributes": True}`
- `ApplicationRequestDetail` — extends `ApplicationRequestRead` with: `vendor: VendorRead | None`, `asset: AssetRead | None`, `history: list[HistoryRead]`, `scan_results: list[ScanResultRead]`

### Router (`backend/app/api/v1/application_requests.py`)

```
prefix="/application-requests", tags=["application-requests"]
```

| Method | Path | Description |
|---|---|---|
| GET | / | List all; filters: status, criticality, assigned_to, search; paginated; default order created_at DESC |
| GET | /{id} | Full detail — joins vendor, asset, history, scan results |
| POST | / | Create; if vendor_id+asset_id+auto_scan: set status=security_scan, fire background task |
| PUT | /{id} | Update free fields (not status) |
| PUT | /{id}/status | Change status; append history row |
| POST | /{id}/approve | Set approved; append history |
| POST | /{id}/reject | Set rejected; append history |
| POST | /{id}/rescan | 202; calls create_pending_results + fires run_request_scan background task |
| GET | /{id}/history | Return history rows for request, newest first |

**Creation flow with auto-scan:**
1. Create `ApplicationRequest` record with `status="security_scan"`
2. `db.commit()`
3. Log initial history entry: `from_status=None`, `to_status="new"`, `changed_by="system"`
4. Log second history entry: `from_status="new"`, `to_status="security_scan"`, `changed_by="system"`, `comment="Auto-scan triggered"`
5. Fire background task: `run_request_scan(asset_id, request_id)`

**Creation flow without auto-scan (or no asset):**
1. Create `ApplicationRequest` record with `status="new"`
2. `db.commit()`
3. Log history entry: `from_status=None`, `to_status="new"`, `changed_by="system"`

### Scan service (`backend/app/services/request_scan.py`)

```python
def run_request_scan(asset_id: int, request_id: int) -> None:
    run_full_scan(asset_id)  # existing orchestrator
    with SessionLocal() as db:
        req = db.get(ApplicationRequest, request_id)
        if req and req.status == "security_scan":
            req.status = "assessment"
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
```

---

## Frontend

### Types (`frontend/lib/types.ts` additions)

```typescript
export type RequestStatus = "new" | "vendor_check" | "security_scan" | "assessment" | "review" | "approved" | "rejected";
export type RequestCriticality = "Low" | "Medium" | "High" | "Critical";

export interface ApplicationRequest {
  id: number;
  title: string;
  description: string | null;
  requester_name: string;
  requester_email: string;
  business_justification: string | null;
  servicenow_reference: string | null;
  criticality: RequestCriticality;
  status: RequestStatus;
  vendor_id: number | null;
  asset_id: number | null;
  assigned_to: string | null;
  approver: string | null;
  approval_comment: string | null;
  approved_at: string | null;
  rejected_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RequestHistory {
  id: number;
  request_id: number;
  from_status: string | null;
  to_status: string;
  changed_by: string;
  comment: string | null;
  created_at: string;
}

export interface ApplicationRequestDetail extends ApplicationRequest {
  vendor: Vendor | null;
  asset: Asset | null;
  history: RequestHistory[];
  scan_results: SecurityScanResult[];
}
```

### API functions (`frontend/lib/api.ts` additions)

Named functions following existing patterns:
- `getApplicationRequests(filters)` → `PaginatedResponse<ApplicationRequest>`
- `getApplicationRequest(id)` → `ApplicationRequestDetail`
- `createApplicationRequest(payload)` → `ApplicationRequest`
- `updateApplicationRequest(id, payload)` → `ApplicationRequest`
- `changeRequestStatus(id, payload)` → `ApplicationRequest`
- `approveRequest(id, payload)` → `ApplicationRequest`
- `rejectRequest(id, payload)` → `ApplicationRequest`
- `rescanRequest(id)` → void (202)
- `getRequestHistory(id)` → `RequestHistory[]`

### Navigation (`Sidebar.tsx`)

Add "Requests" nav item between Dashboard and Vendors (first position after Dashboard). Badge shows count of requests in `new | review` status — fetched via `getApplicationRequests({status: "new", limit: 0})` + same for "review", summed. Badge uses accent color background.

Sidebar item:
```
{ label: "Requests", href: "/requests", badgeStatuses: ["new", "review"] }
```

### Wizard (`/requests/new`)

**State:** Single `formData` object + `step` (1–4) + `submitting` boolean.

**Step 1 fields:**
- `title` (required, text input)
- `description` (textarea, optional)
- `business_justification` (textarea, optional)
- `requester_name` (required)
- `requester_email` (required, type="email")
- `criticality` (4-button selector: Low/Medium/High/Critical)
- `servicenow_reference` (optional, labeled "ServiceNow Ticket ID")

**Step 2 — Vendor mode toggle:** "Find existing" / "Create new" segmented control.
- Find existing: `VendorCombobox` component; on selection show vendor info card (criticality badge, risk score)
- Create new: inline fields: `name` (required), `category` (select), `country`, `contact_email`

**Step 3 — Asset mode toggle:** "Find existing" / "Create new".
- Find existing: search input (`GET /api/v1/assets?search=...&vendor_id=...`), results list to pick from
- Create new: `name` (required), `type` (select), `version` (required), `data_classification`

**Step 4 — Review & Submit:**
- Summary of all entered data in labeled sections
- "Automatically start security scan after submission" checkbox (visible + checked by default only when both vendor and asset are provided/to-be-created)
- Submit sequence: `POST /vendors` (if new vendor) → `POST /assets` (if new asset, using vendor_id) → `POST /application-requests` → `router.push("/requests")`

**Validation:** Each "Next" click validates required fields for that step and shows inline error messages.

### Kanban Board (`/requests`)

**Data fetch:** `GET /api/v1/application-requests?limit=200` — all requests. Client-side group by status.

**Columns (ordered):**

| Column label | Status value(s) |
|---|---|
| New Request | `new` |
| Vendor Check | `vendor_check` |
| Security Scan | `security_scan` |
| Assessment | `assessment` |
| Review | `review` |
| Approved / Rejected | `approved`, `rejected` |

**Layout:** `flex flex-row gap-4 overflow-x-auto pb-4`. Each column: `min-w-[260px]`.

**Card content:**
- Title (font-medium, truncated to 2 lines)
- Requester name (text-muted, text-sm)
- Criticality badge (using existing badge colors)
- Assigned to (text-sm, muted; "Unassigned" if null)
- Days in current stage: `floor((now - request.last_status_changed_at ?? request.created_at) / 86400000)` + "d" — computed client-side from `last_status_changed_at` field on the request (avoids N+1 history queries for 200 cards)
- Scan status pill (only in `security_scan` column): pending/running/completed/failed

**Filter bar:** Above the board. Criticality multi-filter (button group), assigned_to text input, search input (matches title). All filter client-side from the already-fetched dataset.

**Topbar:** Page title "Requests" left, "New Request" button right.

### Request Detail (`/requests/[id]`)

**Layout:** `flex gap-6`. Main content `flex-1`. Sidebar `w-72 shrink-0`.

**Main content sections (top to bottom):**

1. Request header card: title, criticality badge, status badge, requester name + email, business justification, ServiceNow reference (if set).
2. Vendor section card: vendor name + criticality + risk score + link, or "No vendor linked" placeholder.
3. Asset section card: asset name + type + version + link, or "No asset linked" placeholder.
4. Security Intelligence Panel: `<SecurityIntelPanel assetId={...} vendorId={...} />` — rendered only if `asset_id` is set. Re-scan button calls `rescanRequest(id)` then reloads panel.
5. Assessments section: list of assessments filtered by `vendor_id` of the linked vendor (there is no direct `request_id → assessment` FK in the existing schema — assessments are contextually related via the shared vendor). Each row: type label + status badge + "Open" link. Note shown: "Assessments for this vendor."
6. Status history timeline: vertical list, newest first. Each item: from→to status labels, `changed_by`, formatted date, comment.

**Sidebar sections:**

1. Current status badge (large) + "Advance to next stage" button → calls `changeRequestStatus`.
2. Assigned to — inline edit (click label to show input, save on blur, calls `updateApplicationRequest`).
3. Approver — same inline edit pattern.
4. Approval section (only when `status === "review"`):
   - "Approve" (green button) — opens inline comment textarea, confirm calls `approveRequest`
   - "Reject" (red button) — opens inline comment textarea (required), confirm calls `rejectRequest`
5. Quick links: icon links to vendor profile, asset profile.

**Status progression map (for "Advance" button):**
```
new → vendor_check → security_scan → assessment → review → (approve/reject)
```
Button label shows the next status name. Hidden/disabled when status is `approved` or `rejected`.

---

## Key Design Decisions

- **Criticality enum is separate from `vendorcriticality`** — same values, different DB enum name. Avoids accidental coupling. If vendor criticality values ever change, request criticality stays stable.
- **`changed_by` is caller-provided string** — consistent with `created_by`/`assigned_to` pattern in assessments. Ready for real auth swap later.
- **`last_status_changed_at` avoids N+1 queries** — Kanban board fetches 200 requests flat; loading history per card would be 200 extra DB queries. `last_status_changed_at` on the request itself is updated on every `PUT /status`, `POST /approve`, `POST /reject`, and on auto-scan trigger. Used to compute "days in current stage" client-side.
- **Assessments on detail page are vendor-scoped** — The assessment schema has no `request_id` FK. Assessments shown on the request detail are filtered by the request's `vendor_id`. This is intentional and avoids a schema change; the relationship is labeled "Assessments for this vendor" in the UI.
- **Wizard creates vendor/asset only on final submit** — no orphaned records from abandoned sessions.
- **Kanban groups client-side** — single list endpoint, flat result, grouped in React. No bespoke Kanban endpoint.
- **Scan wrapper (`run_request_scan`) is separate from orchestrator** — keeps `orchestrator.py` pure (only knows about assets). Wrapper opens its own `SessionLocal()` session, matching existing orchestrator pattern.
- **`SecurityIntelPanel` is reused as-is** — it already accepts `assetId` + `vendorId` props. Re-scan on the detail page calls the new rescan endpoint rather than the asset scan endpoint directly.
- **Approval comment field serves dual purpose** — used for approval comment when approved, for rejection reason when rejected. Single column, semantics clear from `status`.
