"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  applyEnrichment,
  getEnrichmentSuggestions,
  getOsintRollup,
  getOsintStatus,
  triggerOsintScan,
} from "@/lib/api";
import type {
  EnrichmentSuggestion,
  OSINTResult,
  OSINTSnapshot,
  OSINTSource,
  ScanStatus,
} from "@/lib/types";

const SOURCE_META: Record<OSINTSource, { label: string; description: string }> = {
  hibp: { label: "HaveIBeenPwned", description: "Domain data-breach exposure" },
  crtsh: { label: "Certificate Transparency", description: "crt.sh subdomains & issuers" },
  dns: { label: "DNS / E-Mail Security", description: "SPF, DMARC, MX posture" },
  tls_headers: { label: "Web Security Headers", description: "HTTPS & security headers" },
  sanctions: { label: "Sanctions / PEP", description: "OpenSanctions screening" },
  ai_osint: { label: "KI-OSINT (Claude)", description: "Web-search synthesis & enrichment" },
};

const SOURCES: OSINTSource[] = ["hibp", "crtsh", "dns", "tls_headers", "sanctions", "ai_osint"];

const SEV_COLORS: Record<string, string> = {
  Critical: "#f87171",
  High: "#fb923c",
  Medium: "#fbbf24",
  Low: "#7dd3fc",
};

interface AiFinding {
  severity: string;
  title: string;
  description?: string;
  source?: string;
}
interface AiResult {
  overall_score?: number;
  summary?: string;
  findings?: AiFinding[];
  suggested_risks?: { category: string; title: string; likelihood: number; impact: number }[];
  skipped?: boolean;
  reason?: string;
  error?: string;
}

function StatusPill({ status }: { status: ScanStatus | "idle" }) {
  const config: Record<string, { label: string; color: string }> = {
    idle: { label: "—", color: "#64748b" },
    pending: { label: "Pending", color: "#64748b" },
    running: { label: "Scanning…", color: "#fb923c" },
    completed: { label: "Done", color: "#86efac" },
    failed: { label: "Failed", color: "#f87171" },
  };
  const c = config[status] ?? config.idle;
  return <span className="text-xs font-medium" style={{ color: c.color }}>{c.label}</span>;
}

function renderSourceResult(source: OSINTSource, results: Record<string, unknown>) {
  const r = results as Record<string, unknown>;
  if (r.skipped) return <p className="text-xs mt-2" style={{ color: "#64748b" }}>Skipped: {String(r.reason)}</p>;
  if (r.error) return <p className="text-xs mt-2" style={{ color: "#f87171" }}>Error: {String(r.error)}</p>;

  if (source === "hibp") {
    const breaches = (r.breaches as { name: string; email_count: number }[]) ?? [];
    if (breaches.length === 0) return <p className="text-xs mt-2" style={{ color: "#86efac" }}>✓ No breaches for {String(r.domain)}</p>;
    return (
      <div className="mt-2 text-xs" style={{ color: "#94a3b8" }}>
        <p style={{ color: "#f87171" }}>{breaches.length} breach(es) for {String(r.domain)}</p>
        {breaches.slice(0, 6).map((b) => <p key={b.name}>● {b.name} ({b.email_count})</p>)}
      </div>
    );
  }
  if (source === "crtsh") {
    return (
      <p className="text-xs mt-2" style={{ color: "#94a3b8" }}>
        {String(r.subdomain_count ?? 0)} subdomains · {String(r.certificate_count ?? 0)} certificates
      </p>
    );
  }
  if (source === "dns") {
    const findings = (r.findings as string[]) ?? [];
    return (
      <div className="mt-2 text-xs" style={{ color: "#94a3b8" }}>
        <p>SPF: {r.has_spf ? "✓" : "✗"} · DMARC: {r.has_dmarc ? `✓ (${String(r.dmarc_policy ?? "?")})` : "✗"} · MX: {((r.mx_hosts as string[]) ?? []).length}</p>
        {findings.map((f) => <p key={f} style={{ color: "#fb923c" }}>⚠ {f}</p>)}
      </div>
    );
  }
  if (source === "tls_headers") {
    if (!r.reachable) return <p className="text-xs mt-2" style={{ color: "#f87171" }}>Not reachable</p>;
    const missing = (r.missing_headers as string[]) ?? [];
    return (
      <div className="mt-2 text-xs" style={{ color: "#94a3b8" }}>
        <p>HTTPS: {r.https ? "✓" : "✗"} · Status {String(r.status_code)}</p>
        {missing.length > 0 && <p style={{ color: "#fb923c" }}>Missing: {missing.join(", ")}</p>}
      </div>
    );
  }
  if (source === "sanctions") {
    const strong = Number(r.strong_matches ?? 0);
    const total = Number(r.total ?? 0);
    if (total === 0) return <p className="text-xs mt-2" style={{ color: "#86efac" }}>✓ No sanctions/PEP matches</p>;
    return (
      <p className="text-xs mt-2" style={{ color: strong > 0 ? "#f87171" : "#fb923c" }}>
        {total} candidate match(es), {strong} strong
      </p>
    );
  }
  if (source === "ai_osint") {
    const ai = r as unknown as AiResult;
    return (
      <div className="mt-2">
        {ai.summary && <p className="text-xs mb-2" style={{ color: "#94a3b8" }}>{ai.summary}</p>}
        {(ai.findings ?? []).map((f, i) => (
          <div key={i} className="flex items-start gap-2 text-xs mb-1">
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: SEV_COLORS[f.severity] ?? "#64748b", display: "inline-block", marginTop: 4, flexShrink: 0 }} />
            <div>
              <span style={{ color: "#f1f5f9", fontWeight: 500 }}>{f.title}</span>
              {f.description && <p style={{ color: "#94a3b8" }}>{f.description}</p>}
            </div>
          </div>
        ))}
      </div>
    );
  }
  return <p className="text-xs mt-2" style={{ color: "#64748b" }}>{JSON.stringify(r).slice(0, 200)}</p>;
}

interface Props {
  vendorId: number;
  onApplied?: () => void;
}

export default function VendorOSINTPanel({ vendorId, onApplied }: Props) {
  const [results, setResults] = useState<OSINTResult[]>([]);
  const [snapshot, setSnapshot] = useState<OSINTSnapshot | null>(null);
  const [suggestions, setSuggestions] = useState<EnrichmentSuggestion[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [applyMsg, setApplyMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
  }, []);

  const refreshAux = useCallback(async () => {
    try {
      const [rollup, sugg] = await Promise.all([
        getOsintRollup(vendorId),
        getEnrichmentSuggestions(vendorId),
      ]);
      setSnapshot(rollup.latest_snapshot);
      setSuggestions(sugg);
    } catch {
      /* non-fatal */
    }
  }, [vendorId]);

  const fetchStatus = useCallback(async () => {
    try {
      const data = await getOsintStatus(vendorId);
      setResults(data);
      const allDone = data.length > 0 && data.every((r) => r.status === "completed" || r.status === "failed");
      if (allDone) {
        stopPolling();
        setScanning(false);
        await refreshAux();
      }
    } catch {
      stopPolling();
      setScanning(false);
    }
  }, [vendorId, stopPolling, refreshAux]);

  useEffect(() => {
    fetchStatus();
    refreshAux();
    return stopPolling;
  }, [fetchStatus, refreshAux, stopPolling]);

  const handleScan = async () => {
    setError(null);
    setScanning(true);
    setApplyMsg(null);
    try {
      await triggerOsintScan(vendorId);
      await fetchStatus();
      pollRef.current = setInterval(fetchStatus, 3000);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to start OSINT scan");
      setScanning(false);
    }
  };

  const toggle = (field: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(field)) next.delete(field);
      else next.add(field);
      return next;
    });
  };

  const handleApply = async () => {
    const fields: Record<string, string> = {};
    for (const s of suggestions) {
      if (selected.has(s.field)) fields[s.field] = s.value;
    }
    if (Object.keys(fields).length === 0) return;
    try {
      const res = await applyEnrichment(vendorId, fields);
      const n = Object.keys(res.applied ?? {}).length;
      setApplyMsg(`✓ ${n} Feld(er) übernommen`);
      setSelected(new Set());
      await refreshAux();
      onApplied?.();
    } catch (e: unknown) {
      setApplyMsg(e instanceof Error ? e.message : "Übernahme fehlgeschlagen");
    }
  };

  const bySource = Object.fromEntries(results.map((r) => [r.source, r])) as Record<OSINTSource, OSINTResult | undefined>;
  const score = snapshot?.overall_score ?? null;
  const scoreColor = score == null ? "#64748b" : score >= 70 ? "#f87171" : score >= 40 ? "#fb923c" : "#86efac";

  return (
    <Card>
      <div className="flex items-start justify-between mb-3">
        <div>
          <h2 className="text-sm font-semibold" style={{ color: "#f1f5f9" }}>OSINT-Check</h2>
          {score != null && (
            <div className="flex items-baseline gap-2 mt-1">
              <span style={{ fontSize: 24, fontWeight: 700, color: scoreColor }}>{score}</span>
              <span style={{ color: "#64748b", fontSize: 12 }}>/100 OSINT-Risiko</span>
            </div>
          )}
        </div>
        <Button size="sm" onClick={handleScan} disabled={scanning}>
          {scanning ? "Scanning…" : results.length > 0 ? "Re-Scan" : "OSINT-Check starten"}
        </Button>
      </div>

      {error && <p className="text-xs mb-2" style={{ color: "#f87171" }}>{error}</p>}

      {suggestions.length > 0 && (
        <div className="mb-3" style={{ background: "#131720", border: "0.5px solid #1e2433", borderRadius: 10, padding: "12px 14px" }}>
          <p className="text-xs font-medium mb-2" style={{ color: "#f1f5f9" }}>Vorgeschlagene Ergänzungen</p>
          {suggestions.map((s) => (
            <label key={s.field} className="flex items-start gap-2 text-xs mb-1" style={{ cursor: "pointer" }}>
              <input type="checkbox" checked={selected.has(s.field)} onChange={() => toggle(s.field)} style={{ accentColor: "#4f46e5", marginTop: 2 }} />
              <span style={{ color: "#94a3b8" }}>
                <span style={{ color: "#f1f5f9", fontWeight: 500 }}>{s.field}</span>: {s.value}
                {s.confidence != null && <span style={{ color: "#64748b" }}> · {Math.round(s.confidence * 100)}%</span>}
                {!s.is_empty && <span style={{ color: "#fb923c" }}> · überschreibt &quot;{s.current_value}&quot;</span>}
                {s.source && <span style={{ color: "#64748b" }}> · {s.source}</span>}
              </span>
            </label>
          ))}
          <div className="flex items-center gap-2 mt-2">
            <Button size="sm" variant="secondary" onClick={handleApply} disabled={selected.size === 0}>
              {selected.size > 0 ? `${selected.size} übernehmen` : "Auswählen"}
            </Button>
            {applyMsg && <span className="text-xs" style={{ color: "#86efac" }}>{applyMsg}</span>}
          </div>
        </div>
      )}

      <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}>
        {SOURCES.map((source) => {
          const result = bySource[source];
          const status: ScanStatus | "idle" = result?.status ?? "idle";
          const meta = SOURCE_META[source];
          return (
            <div key={source} style={{ background: "#131720", border: "0.5px solid #1e2433", borderRadius: 10, padding: "12px 14px" }}>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm font-medium" style={{ color: "#f1f5f9" }}>{meta.label}</p>
                  <p className="text-xs" style={{ color: "#64748b" }}>{meta.description}</p>
                </div>
                <StatusPill status={status} />
              </div>
              {status === "completed" && result?.results && renderSourceResult(source, result.results)}
              {status === "failed" && <p className="text-xs mt-2" style={{ color: "#f87171" }}>Failed: {result?.error ?? "unknown"}</p>}
              {status === "idle" && <p className="text-xs mt-2" style={{ color: "#64748b" }}>Noch nicht geprüft</p>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
