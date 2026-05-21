"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

import SecurityIntelPanel from "@/components/SecurityIntelPanel";
import { Button } from "@/components/ui/Button";
import {
  approveRequest,
  changeRequestStatus,
  getApplicationRequest,
  getAssessments,
  rejectRequest,
  rescanRequest,
  updateApplicationRequest,
} from "@/lib/api";
import type { ApplicationRequestDetail, Assessment, RequestCriticality, RequestStatus } from "@/lib/types";

// ── constants ─────────────────────────────────────────────────────────────────

const CRIT_COLORS: Record<RequestCriticality, { color: string; bg: string }> = {
  Critical: { color: "#f87171", bg: "#3b1a1a" },
  High:     { color: "#fb923c", bg: "#2d1f0e" },
  Medium:   { color: "#86efac", bg: "#1f2a1a" },
  Low:      { color: "#7dd3fc", bg: "#0f1f2a" },
};

const STATUS_COLORS: Record<string, { color: string; bg: string }> = {
  new:            { color: "#94a3b8", bg: "#1e2433" },
  vendor_check:   { color: "#818cf8", bg: "#1e1b4b" },
  security_scan:  { color: "#fb923c", bg: "#2d1f0e" },
  assessment:     { color: "#86efac", bg: "#1f2a1a" },
  review:         { color: "#fbbf24", bg: "#292010" },
  approved:       { color: "#4ade80", bg: "#0f2a1a" },
  rejected:       { color: "#f87171", bg: "#3b1a1a" },
};

const STATUS_LABELS: Record<string, string> = {
  new: "New Request", vendor_check: "Vendor Check", security_scan: "Security Scan",
  assessment: "Assessment", review: "Review", approved: "Approved", rejected: "Rejected",
};

const NEXT_STATUS: Partial<Record<RequestStatus, RequestStatus>> = {
  new: "vendor_check",
  vendor_check: "security_scan",
  security_scan: "assessment",
  assessment: "review",
};

// ── helpers ───────────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  const col = STATUS_COLORS[status] ?? { color: "#94a3b8", bg: "#1e2433" };
  return (
    <span className="text-xs font-medium px-2 py-0.5 rounded" style={{ color: col.color, background: col.bg }}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

function CritBadge({ criticality }: { criticality: RequestCriticality }) {
  const col = CRIT_COLORS[criticality];
  return (
    <span className="text-xs font-medium px-2 py-0.5 rounded" style={{ color: col.color, background: col.bg }}>
      {criticality}
    </span>
  );
}

function InlineEdit({ value, onSave, placeholder }: {
  value: string | null; onSave: (v: string) => Promise<void>; placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [saving, setSaving] = useState(false);

  if (!editing) {
    return (
      <button
        onClick={() => { setDraft(value ?? ""); setEditing(true); }}
        className="text-sm text-left"
        style={{ color: value ? "#f1f5f9" : "#64748b" }}
      >
        {value || placeholder || "—"}
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <input
        autoFocus
        className="text-sm rounded px-2 py-1 flex-1 outline-none"
        style={{ background: "#1e2433", border: "0.5px solid #4f46e5", color: "#f1f5f9" }}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            setSaving(true);
            onSave(draft).finally(() => { setSaving(false); setEditing(false); });
          }
          if (e.key === "Escape") setEditing(false);
        }}
      />
      <button
        onClick={() => {
          setSaving(true);
          onSave(draft).finally(() => { setSaving(false); setEditing(false); });
        }}
        className="text-xs px-2 py-1 rounded"
        style={{ background: "#4f46e5", color: "#fff" }}
        disabled={saving}
      >
        {saving ? "…" : "Save"}
      </button>
    </div>
  );
}

// ── main ──────────────────────────────────────────────────────────────────────

export default function RequestDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [req, setReq] = useState<ApplicationRequestDetail | null>(null);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [panelKey, setPanelKey] = useState(0);

  // Approval/rejection inline form
  const [approvalMode, setApprovalMode] = useState<"none" | "approve" | "reject">("none");
  const [approvalComment, setApprovalComment] = useState("");
  const [approverName, setApproverName] = useState("");
  const [approvalSaving, setApprovalSaving] = useState(false);

  const loadRequest = useCallback(() => {
    getApplicationRequest(Number(id))
      .then(setReq)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => { loadRequest(); }, [loadRequest]);

  useEffect(() => {
    if (!req?.vendor_id) return;
    getAssessments({ vendor_id: req.vendor_id, limit: 10 })
      .then((r) => setAssessments(r.items))
      .catch(() => {});
  }, [req?.vendor_id]);

  if (loading) return <p className="p-6 text-sm" style={{ color: "#64748b" }}>Loading…</p>;
  if (error || !req) return <p className="p-6 text-sm text-red-400">{error ?? "Not found"}</p>;

  const nextStatus = NEXT_STATUS[req.status as RequestStatus];
  const isTerminal = req.status === "approved" || req.status === "rejected";

  async function handleAdvance() {
    if (!nextStatus) return;
    await changeRequestStatus(req!.id, { to_status: nextStatus, changed_by: "System" });
    loadRequest();
  }

  async function handleApprove() {
    setApprovalSaving(true);
    try {
      await approveRequest(req!.id, {
        approver: approverName || "System",
        changed_by: "System",
        comment: approvalComment || undefined,
      });
      setApprovalMode("none");
      loadRequest();
    } finally {
      setApprovalSaving(false);
    }
  }

  async function handleReject() {
    if (!approvalComment.trim()) return;
    setApprovalSaving(true);
    try {
      await rejectRequest(req!.id, { reason: approvalComment, changed_by: "System" });
      setApprovalMode("none");
      loadRequest();
    } finally {
      setApprovalSaving(false);
    }
  }

  async function handleRescan() {
    await rescanRequest(req!.id);
    setPanelKey((k) => k + 1);
    loadRequest();
  }

  void router;

  return (
    <div className="flex gap-6 p-6" style={{ minHeight: "100vh", background: "#0f1117" }}>
      {/* Main content */}
      <div className="flex-1 flex flex-col gap-4 min-w-0">

        {/* Header card */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <div className="flex items-start gap-3 flex-wrap mb-2">
            <h1 className="text-lg font-semibold flex-1" style={{ color: "#f1f5f9" }}>{req.title}</h1>
            <CritBadge criticality={req.criticality as RequestCriticality} />
            <StatusBadge status={req.status} />
          </div>
          <p className="text-sm mb-1" style={{ color: "#64748b" }}>
            {req.requester_name} · <a href={`mailto:${req.requester_email}`} style={{ color: "#818cf8" }}>{req.requester_email}</a>
          </p>
          {req.business_justification && (
            <p className="text-sm mt-2" style={{ color: "#94a3b8" }}>{req.business_justification}</p>
          )}
          {req.servicenow_reference && (
            <p className="text-xs mt-1" style={{ color: "#64748b" }}>
              ServiceNow: <span style={{ color: "#818cf8" }}>{req.servicenow_reference}</span>
            </p>
          )}
        </div>

        {/* Vendor card */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <h2 className="text-sm font-semibold mb-2" style={{ color: "#818cf8" }}>Vendor</h2>
          {req.vendor ? (
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium" style={{ color: "#f1f5f9" }}>{req.vendor.name}</p>
                <p className="text-xs mt-0.5" style={{ color: "#64748b" }}>
                  Criticality: {req.vendor.criticality}
                  {req.vendor.risk_score != null && ` · Risk score: ${req.vendor.risk_score}`}
                </p>
              </div>
              <Link href={`/vendors/${req.vendor.id}`} className="text-xs" style={{ color: "#818cf8" }}>
                Open Profile →
              </Link>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "#64748b" }}>No vendor linked yet.</p>
          )}
        </div>

        {/* Asset card */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <h2 className="text-sm font-semibold mb-2" style={{ color: "#818cf8" }}>Software / Asset</h2>
          {req.asset ? (
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium" style={{ color: "#f1f5f9" }}>{req.asset.name}</p>
                <p className="text-xs mt-0.5" style={{ color: "#64748b" }}>
                  {req.asset.type} · v{req.asset.version ?? "?"}
                </p>
              </div>
              <Link href={`/assets/${req.asset.id}`} className="text-xs" style={{ color: "#818cf8" }}>
                Open Asset →
              </Link>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "#64748b" }}>No asset linked yet.</p>
          )}
        </div>

        {/* Security Intelligence Panel */}
        {req.asset_id && (
          <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold" style={{ color: "#818cf8" }}>Security Intelligence</h2>
              <Button
                onClick={handleRescan}
                style={{ fontSize: 12, padding: "4px 10px", background: "transparent", border: "0.5px solid #1e2433", color: "#64748b" }}
              >
                Re-scan
              </Button>
            </div>
            <SecurityIntelPanel
              key={panelKey}
              assetId={req.asset_id}
              vendorId={req.vendor_id ?? 0}
              onScan={handleRescan}
            />
          </div>
        )}

        {/* Assessments */}
        {req.vendor_id && (
          <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
            <h2 className="text-sm font-semibold mb-2" style={{ color: "#818cf8" }}>
              Assessments for this vendor
            </h2>
            {assessments.length === 0 ? (
              <p className="text-sm" style={{ color: "#64748b" }}>No assessments yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {assessments.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-sm">
                    <span style={{ color: "#f1f5f9" }}>{a.type.replace(/_/g, " ")}</span>
                    <div className="flex items-center gap-3">
                      <span style={{ color: "#64748b" }}>{a.status}</span>
                      <Link href={`/assessments/${a.id}`} className="text-xs" style={{ color: "#818cf8" }}>
                        Open →
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* History timeline */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <h2 className="text-sm font-semibold mb-3" style={{ color: "#818cf8" }}>Status History</h2>
          {req.history.length === 0 ? (
            <p className="text-sm" style={{ color: "#64748b" }}>No history yet.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {req.history.map((h) => (
                <div key={h.id} className="flex items-start gap-3">
                  <div className="w-2 h-2 rounded-full mt-1.5 shrink-0" style={{ background: "#4f46e5" }} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {h.from_status && (
                        <StatusBadge status={h.from_status} />
                      )}
                      {h.from_status && <span style={{ color: "#64748b", fontSize: 12 }}>→</span>}
                      <StatusBadge status={h.to_status} />
                      <span className="text-xs" style={{ color: "#64748b" }}>by {h.changed_by}</span>
                      <span className="text-xs" style={{ color: "#64748b" }}>
                        {new Date(h.created_at).toLocaleString()}
                      </span>
                    </div>
                    {h.comment && (
                      <p className="text-xs mt-0.5" style={{ color: "#94a3b8" }}>{h.comment}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Sidebar */}
      <div className="shrink-0 flex flex-col gap-4" style={{ width: 280 }}>

        {/* Current status + advance */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <p className="text-xs font-medium mb-2" style={{ color: "#64748b" }}>Current Status</p>
          <StatusBadge status={req.status} />
          {!isTerminal && nextStatus && (
            <Button className="w-full mt-3 text-sm" onClick={handleAdvance}>
              Advance to {STATUS_LABELS[nextStatus] ?? nextStatus}
            </Button>
          )}
          {req.status === "review" && (
            <div className="flex gap-2 mt-2">
              <button
                onClick={() => setApprovalMode("approve")}
                className="flex-1 py-2 rounded text-sm font-medium"
                style={{ background: "#0f2a1a", border: "0.5px solid #22c55e", color: "#4ade80" }}
              >
                Approve
              </button>
              <button
                onClick={() => setApprovalMode("reject")}
                className="flex-1 py-2 rounded text-sm font-medium"
                style={{ background: "#3b1a1a", border: "0.5px solid #ef4444", color: "#f87171" }}
              >
                Reject
              </button>
            </div>
          )}

          {/* Inline approval form */}
          {approvalMode !== "none" && (
            <div className="mt-3 flex flex-col gap-2">
              {approvalMode === "approve" && (
                <input
                  className="text-sm rounded px-2 py-1.5 outline-none w-full"
                  style={{ background: "#1e2433", border: "0.5px solid #1e2433", color: "#f1f5f9" }}
                  placeholder="Your name (approver)"
                  value={approverName}
                  onChange={(e) => setApproverName(e.target.value)}
                />
              )}
              <textarea
                className="text-sm rounded px-2 py-1.5 outline-none w-full"
                style={{ background: "#1e2433", border: "0.5px solid #1e2433", color: "#f1f5f9", minHeight: 60 }}
                placeholder={approvalMode === "reject" ? "Rejection reason (required)" : "Comment (optional)"}
                value={approvalComment}
                onChange={(e) => setApprovalComment(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  onClick={approvalMode === "approve" ? handleApprove : handleReject}
                  disabled={approvalSaving || (approvalMode === "reject" && !approvalComment.trim())}
                  className="flex-1 py-1.5 rounded text-xs font-medium"
                  style={{
                    background: approvalMode === "approve" ? "#4ade80" : "#ef4444",
                    color: "#fff",
                  }}
                >
                  {approvalSaving ? "…" : "Confirm"}
                </button>
                <button
                  onClick={() => setApprovalMode("none")}
                  className="flex-1 py-1.5 rounded text-xs"
                  style={{ background: "#1e2433", color: "#64748b" }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Assigned to */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <p className="text-xs font-medium mb-2" style={{ color: "#64748b" }}>Assigned To</p>
          <InlineEdit
            value={req.assigned_to}
            placeholder="Click to assign"
            onSave={async (v) => {
              await updateApplicationRequest(req.id, { assigned_to: v || null });
              loadRequest();
            }}
          />
        </div>

        {/* Approver */}
        <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          <p className="text-xs font-medium mb-2" style={{ color: "#64748b" }}>Approver</p>
          <InlineEdit
            value={req.approver}
            placeholder="Click to set approver"
            onSave={async (v) => {
              await updateApplicationRequest(req.id, { approver: v || null });
              loadRequest();
            }}
          />
        </div>

        {/* Quick links */}
        {(req.vendor_id || req.asset_id) && (
          <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
            <p className="text-xs font-medium mb-2" style={{ color: "#64748b" }}>Quick Links</p>
            <div className="flex flex-col gap-1">
              {req.vendor_id && (
                <Link href={`/vendors/${req.vendor_id}`} className="text-xs" style={{ color: "#818cf8" }}>
                  → Open Vendor Profile
                </Link>
              )}
              {req.asset_id && (
                <Link href={`/assets/${req.asset_id}`} className="text-xs" style={{ color: "#818cf8" }}>
                  → Open Asset Profile
                </Link>
              )}
              {req.vendor_id && (
                <Link href={`/assessments?vendor_id=${req.vendor_id}`} className="text-xs" style={{ color: "#818cf8" }}>
                  → View Assessments
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
