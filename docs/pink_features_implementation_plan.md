# Implementierungsplan: Pink-Felder der TPRM-App (OSINT & Co.)

> Status-Stand: Phase 1–5 vollständig abgeschlossen und auf `master` gepusht
> (letzter relevanter Commit: `c58af19`). Application-Request-Flow ebenfalls
> fertig (Phase 4b). Offene Punkte: Phase 6–8 sowie zwei API-Keys konfigurieren.

## Legende
- [x] erledigt (committet auf `master`)
- [ ] offen

---

## Context
Die im Prozessdiagramm **pinken Felder** ("Custom App Augmentation") sind das,
was die App liefern soll. Threat Intelligence (asset-bezogen) und Dashboard
existierten bereits. Dieser Plan ergänzt die fehlenden Pink-Felder, mit
**OSINT-Check** als Priorität (inkl. Bestandskunden). Entscheidungen:
freie/offene Quellen + KI, Fokus technisch *und* Compliance, alle Pink-Felder,
Continuous Monitoring via APScheduler.

## Architektur-Leitlinie
Vendor-OSINT spiegelt das bestehende asset-bezogene `security_intel`-Muster
(`orchestrator.py`, `SecurityScanResult`, `ai_check.py`, `SecurityIntelPanel.tsx`).

---

## Phase 1 — OSINT-Fundament  [x]
- [x] AP1.1 Modelle `VendorOSINTResult` + `VendorOSINTSnapshot`
      (`backend/app/models/vendor_osint.py`), in `models/__init__.py` registriert
- [x] AP1.2 Alembic-Migration `0007_vendor_osint` (Kette verifiziert, ein Head)
- [x] AP1.3 `services/vendor_osint/orchestrator.py` (create_pending/_run_one/
      run_full_scan + Snapshot-Schreibung)
- [x] AP1.4 Schemas `schemas/vendor_osint.py` + Router `api/v1/osint.py`
      (Scan / Status / Rollup), in `main.py` registriert
- [x] AP1.5 Config (`virustotal_api_key`, `opensanctions_api_key`) + `dnspython`

## Phase 2 — OSINT-Connectoren (frei/offen)  [x]
- [x] AP2.1 `hibp.py` (Breached-Domain)
- [x] AP2.2 `crtsh.py` (Certificate Transparency / Subdomains)
- [x] AP2.3 `dns_check.py` (SPF / DMARC / MX via dnspython)
- [x] AP2.4 `tls_headers.py` (HTTPS + Security-Header)
- [x] AP2.5 `sanctions.py` (OpenSanctions Match-API)
  - **TODO:** OpenSanctions Auth — API-Key konfigurieren

## Phase 3 — KI-OSINT-Synthese + UI  [x]
- [x] AP3.1 `ai_osint.py` — Claude + `web_search`, strukturiertes JSON
      (score/summary/findings/suggested_risks/enrichment)
  - **TODO:** Claude API Key (`x-api-key`) konfigurieren — 401 Auth-Fehler
- [x] AP3.2 `frontend/components/VendorOSINTPanel.tsx` (Score, Quellen, Polling)
- [x] AP3.3 Panel auf Vendor-Detailseite eingehängt (`app/vendors/[id]/page.tsx`)

## Phase 3b — Vendor-/Asset-Datenanreicherung  [teilweise]
- [x] AP3b.1 `services/vendor_osint/enrichment.py` (Vorschläge aus ai_osint,
      mit Quelle/Confidence; kein stilles Überschreiben)
- [x] AP3b.3 Endpoints `GET /vendors/{id}/enrichment-suggestions` +
      `POST /vendors/{id}/apply-enrichment` (mit AuditLog)
- [x] AP3b.4 UI „Vorgeschlagene Ergänzungen" mit Übernehmen im Panel
- [ ] AP3b.2 **Asset-Anreicherung** (Hersteller/Version normalisieren für bessere
      CVE-Treffer) — noch offen

## Phase 4 — Bestandskunden-Bulk-Lauf  [x]
- [x] AP4.1 `POST /vendors/osint-scan/bulk` (gedrosselt, nur ungeprüfte)
- [x] AP4.2 Bulk-Button „OSINT: Bestandskunden prüfen" auf Vendor-Liste
- [ ] Optional: per-Vendor „OSINT ausstehend"-Badge in der Liste
      (erfordert Erweiterung des List-Endpoints)

## Phase 4b — Application-Request-Workflow  [x]
Vollständig implementiert (nicht im ursprünglichen Plan — nachträglich ergänzt).
- [x] AP4b.1 `models/application_request.py` + Migration
- [x] AP4b.2 `api/v1/application_requests.py` — 9 Endpoints (CRUD, Status,
      Approve/Reject, Rescan)
- [x] AP4b.3 Frontend: Sidebar-Badge, Kanban-Board (`/requests`),
      4-Schritt-Wizard (`/requests/new`), Detail-Seite (`/requests/[id]`)
- [x] AP4b.4 `services/request_scan.py` — koppelt Asset-Scan an Request-Status
      (`security_scan → assessment`)
- [x] AP4b.5 **Bug-Fix** (`c58af19`): Scan synchron statt BackgroundTask
      (Docker-Zuverlässigkeit); NVD-Query um Vendor-Name erweitert; INFO-Logging
      in allen Scan-Services; `SecurityIntelPanel` startet Polling bei
      pending/running Ergebnissen automatisch beim Seitenaufruf

---

## Phase 5 — Auto-Tiering + Acceptance-Criteria  [x]
- [x] AP5.1 `services/tiering.py`: Tier 1–4 aus `vendor.criticality` +
      `asset.data_classification` (Commits `60cea79`, `60cea79`)
- [x] AP5.2 `services/acceptance_criteria.py`: Regelwerk (YAML-Config),
      KEV/Sanktion/Score-Schwelle → pass | review | reject (`68f0666`)
- [x] AP5.3 Modelle `VendorTierAssignment` + `AssessmentAcceptance`,
      Migration `0008` (`8915aa1`, `3900ed9`, `20b8400`)
- [x] AP5.4 Config-Dateien `tiering-matrix.yaml` + `acceptance-criteria.yaml`
      (`62b0ce0`)
- [x] AP5.5 Schemas + Endpoints `POST /vendors/{id}/re-evaluate-tier` +
      `POST /assessments/{id}/evaluate-acceptance` (`ba55ccc`–`014a232`)
- [x] AP5.6 Integration: `determine_tier()` nach OSINT-Bulk-Scan (`3d9a8cc`);
      `evaluate_acceptance()` bei Assessment-Abschluss (`75bb8aa`)

## Phase 6 — Tier 4 Quick Check (KI + OSINT, kein Fragebogen)  [ ]
- [ ] AP6.1 `services/quick_check.py`: orchestriert OSINT + Asset-Security-Scan +
      ai_check/ai_osint → automatisierter Risk-Report (Findings/Risks direkt)
- [ ] AP6.2 Conditional Path im App-Request-Flow: Tier 4 → Quick Check statt
      `assessment` (analog `request_scan.py`-Statusübergang)
- [ ] AP6.3 UI: Quick-Check-Report-Ansicht

## Phase 7 — KI-Vorbefüllung der Fragebögen  [ ]
- [ ] AP7.1 `services/ai_prefill.py` + `POST /assessments/{id}/ai-prefill`
      (Antworten vorbelegen mit confidence + source)
- [ ] AP7.2 `components/AssessmentForm.tsx`: vorbefüllte Antworten markiert
      „KI-Vorschlag – bitte prüfen"
- [ ] Offen: Vendor-Dokument-Upload (kein Datei-Storage vorhanden) klären

## Phase 8 — Continuous Monitoring (APScheduler)  [ ]
- [ ] AP8.1 APScheduler in FastAPI-Lifespan (`app/scheduler.py`, Start/Stop in
      `main.py`); Dependency `apscheduler`
- [ ] AP8.2 Periodischer Re-Scan (OSINT + Security) aktiver Vendors, inkl.
      ungeprüfter Bestandskunden
- [ ] AP8.3 Drift-Erkennung: neuer `VendorOSINTSnapshot` vs. vorheriger
- [ ] AP8.4 `MonitoringEvent`-Modell + Notifications; Vorfall triggert
      automatisches Re-Assessment
- [ ] AP8.5 Dashboard um Monitoring-KPIs ergänzen

---

## Benötigte Secrets / Setup
- Vorhanden: `ANTHROPIC_API_KEY`, `HIBP_API_KEY`, `NVD_API_KEY`
- Neu optional (Free-Tier): `VIRUSTOTAL_API_KEY`, `OPENSANCTIONS_API_KEY`
  (crt.sh / DNS / TLS brauchen keinen Key)
- Neue Dependencies: `dnspython` (gesetzt), später `apscheduler` (Phase 8)

## Verifikation (lokal mit DB)
1. `alembic upgrade head` (führt 0007 aus)
2. Backend starten, Vendor mit echter `website` anlegen
3. `POST /api/v1/vendors/{id}/osint-scan` → Status pollen bis `completed`
4. OSINT-Panel auf Vendor-Detailseite prüfen (Score, Quellen, Vorschläge)
5. Bestandskunden: mehrere Vendors ohne Snapshot → „OSINT: Bestandskunden
   prüfen" auf der Liste auslösen

## Bekannte offene TODOs (API-Keys)
- **Anthropic API Key** (`ANTHROPIC_API_KEY`): Claude AI-Analyse gibt 401 zurück
  — Key in `.env` konfigurieren
- **OpenSanctions API Key** (`OPENSANCTIONS_API_KEY`): Sanctions-Check deaktiviert
  bis Key gesetzt ist
- **HIBP API Key** (`HIBP_API_KEY`): HaveIBeenPwned-Check wird übersprungen
  (Free-Tier-Key genügt für die meisten Use-Cases)

## Hinweis für Terminal-Fortsetzung
- Alle Commits auf `master` gepusht (aktuellster: `c58af19`)
- App läuft in Docker Compose (`docker compose up`), Backend auf Port 8000,
  Frontend auf Port 3000
- End-to-End verifiziert (Playwright): Request-Wizard → Sync-Scan → Detail-Seite
  zeigt `Assessment`-Status + NVD/CISA-KEV-Ergebnisse ohne Hänger
