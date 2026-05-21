"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/Button";
import { getApplicationRequests } from "@/lib/api";
import type { ApplicationRequest, RequestCriticality, RequestStatus } from "@/lib/types";

// ── constants ─────────────────────────────────────────────────────────────────

const CRIT_COLORS: Record<RequestCriticality, { color: string; bg: string }> = {
  Critical: { color: "#f87171", bg: "#3b1a1a" },
  High:     { color: "#fb923c", bg: "#2d1f0e" },
  Medium:   { color: "#86efac", bg: "#1f2a1a" },
  Low:      { color: "#7dd3fc", bg: "#0f1f2a" },
};

const STATUS_COLUMNS: { statuses: RequestStatus[]; label: string }[] = [
  { statuses: ["new"],            label: "New Request" },
  { statuses: ["vendor_check"],   label: "Vendor Check" },
  { statuses: ["security_scan"],  label: "Security Scan" },
  { statuses: ["assessment"],     label: "Assessment" },
  { statuses: ["review"],         label: "Review" },
  { statuses: ["approved", "rejected"], label: "Approved / Rejected" },
];

function daysInStage(req: ApplicationRequest): number {
  const since = req.last_status_changed_at ?? req.created_at;
  return Math.floor((Date.now() - new Date(since).getTime()) / 86400000);
}

// ── card ──────────────────────────────────────────────────────────────────────

function RequestCard({ req }: { req: ApplicationRequest }) {
  const crit = CRIT_COLORS[req.criticality] ?? CRIT_COLORS.Medium;
  const isApproved = req.status === "approved";
  const isRejected = req.status === "rejected";
  const approvalBorder = isApproved ? "#22c55e" : isRejected ? "#ef4444" : undefined;
  const days = daysInStage(req);

  return (
    <Link href={`/requests/${req.id}`}>
      <div
        className="flex flex-col gap-2 p-3 cursor-pointer transition-colors hover:bg-white/5"
        style={{
          background: "#131720",
          border: `0.5px solid ${approvalBorder ?? "#1e2433"}`,
          borderRadius: 10,
          borderLeft: approvalBorder ? `3px solid ${approvalBorder}` : undefined,
        }}
      >
        <p className="text-sm font-medium text-white line-clamp-2">{req.title}</p>
        <p className="text-xs" style={{ color: "#64748b" }}>{req.requester_name}</p>

        <div className="flex items-center justify-between">
          <span
            className="text-xs font-medium px-2 py-0.5 rounded"
            style={{ color: crit.color, background: crit.bg }}
          >
            {req.criticality}
          </span>
          <span className="text-xs" style={{ color: "#64748b" }}>{days}d</span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs" style={{ color: "#64748b" }}>
            {req.assigned_to ?? "Unassigned"}
          </span>
          {req.status === "security_scan" && (
            <span
              className="text-xs px-1.5 py-0.5 rounded"
              style={{ background: "#1e2433", color: "#818cf8" }}
            >
              Scanning…
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

// ── column ────────────────────────────────────────────────────────────────────

function KanbanColumn({
  label,
  statuses,
  requests,
}: {
  label: string;
  statuses: RequestStatus[];
  requests: ApplicationRequest[];
}) {
  const cards = requests.filter((r) => statuses.includes(r.status as RequestStatus));
  return (
    <div className="flex flex-col gap-3" style={{ minWidth: 260, maxWidth: 280 }}>
      <div className="flex items-center justify-between px-1">
        <span className="text-sm font-semibold" style={{ color: "#f1f5f9" }}>{label}</span>
        <span
          className="text-xs font-medium px-2 py-0.5 rounded-full"
          style={{ background: "#1e2433", color: "#64748b" }}
        >
          {cards.length}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {cards.length === 0 ? (
          <div
            className="text-xs text-center py-6"
            style={{ color: "#64748b", border: "0.5px dashed #1e2433", borderRadius: 10 }}
          >
            Empty
          </div>
        ) : (
          cards.map((r) => <RequestCard key={r.id} req={r} />)
        )}
      </div>
    </div>
  );
}

// ── main ──────────────────────────────────────────────────────────────────────

export default function RequestsPage() {
  const router = useRouter();
  const [requests, setRequests] = useState<ApplicationRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filter state
  const [search, setSearch] = useState("");
  const [critFilter, setCritFilter] = useState<RequestCriticality | "">("");
  const [assigneeFilter, setAssigneeFilter] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    getApplicationRequests({ limit: 200 })
      .then((res) => setRequests(res.items))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = requests.filter((r) => {
    if (search && !r.title.toLowerCase().includes(search.toLowerCase())) return false;
    if (critFilter && r.criticality !== critFilter) return false;
    if (assigneeFilter && !(r.assigned_to ?? "").toLowerCase().includes(assigneeFilter.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="flex flex-col gap-4 p-6" style={{ minHeight: "100vh", background: "#0f1117" }}>
      {/* Topbar */}
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold" style={{ color: "#f1f5f9" }}>Requests</h1>
        <Button onClick={() => router.push("/requests/new")}>+ New Request</Button>
      </div>

      {/* Filter bar */}
      <div className="flex items-center gap-3 flex-wrap">
        <input
          className="text-sm rounded px-3 py-1.5 outline-none"
          style={{ background: "#131720", border: "0.5px solid #1e2433", color: "#f1f5f9", width: 200 }}
          placeholder="Search title…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <input
          className="text-sm rounded px-3 py-1.5 outline-none"
          style={{ background: "#131720", border: "0.5px solid #1e2433", color: "#f1f5f9", width: 160 }}
          placeholder="Assigned to…"
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
        />
        <div className="flex gap-1">
          {(["", "Low", "Medium", "High", "Critical"] as const).map((c) => (
            <button
              key={c}
              onClick={() => setCritFilter(c)}
              className="text-xs px-2 py-1 rounded transition-colors"
              style={{
                background: critFilter === c ? "#4f46e5" : "#131720",
                border: "0.5px solid #1e2433",
                color: critFilter === c ? "#fff" : "#64748b",
              }}
            >
              {c || "All"}
            </button>
          ))}
        </div>
      </div>

      {/* Board */}
      {loading ? (
        <p className="text-sm" style={{ color: "#64748b" }}>Loading…</p>
      ) : error ? (
        <p className="text-sm text-red-400">{error}</p>
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-4">
          {STATUS_COLUMNS.map((col) => (
            <KanbanColumn
              key={col.label}
              label={col.label}
              statuses={col.statuses}
              requests={filtered}
            />
          ))}
        </div>
      )}
    </div>
  );
}
