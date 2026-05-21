"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/Button";
import VendorCombobox from "@/components/VendorCombobox";
import {
  createApplicationRequest,
  createAsset,
  createVendor,
  getAssets,
  getVendor,
} from "@/lib/api";
import type { Asset, AssetType, DataClassification, RequestCriticality, Vendor, VendorCategory } from "@/lib/types";

// ── types ─────────────────────────────────────────────────────────────────────

interface WizardState {
  // Step 1
  title: string;
  description: string;
  business_justification: string;
  requester_name: string;
  requester_email: string;
  criticality: RequestCriticality | "";
  servicenow_reference: string;
  // Step 2
  vendorMode: "find" | "create";
  vendorId: number | null;
  vendorData: Vendor | null;
  newVendorName: string;
  newVendorCategory: string;
  newVendorCountry: string;
  newVendorEmail: string;
  // Step 3
  assetMode: "find" | "create";
  assetId: number | null;
  newAssetName: string;
  newAssetType: string;
  newAssetVersion: string;
  newAssetClassification: string;
  // Step 4
  auto_scan: boolean;
}

const INITIAL: WizardState = {
  title: "", description: "", business_justification: "",
  requester_name: "", requester_email: "", criticality: "",
  servicenow_reference: "",
  vendorMode: "find", vendorId: null, vendorData: null,
  newVendorName: "", newVendorCategory: "Software Vendor", newVendorCountry: "", newVendorEmail: "",
  assetMode: "find", assetId: null,
  newAssetName: "", newAssetType: "Software", newAssetVersion: "",
  newAssetClassification: "Internal",
  auto_scan: true,
};

const CRITS: RequestCriticality[] = ["Low", "Medium", "High", "Critical"];
const CRIT_COLORS: Record<RequestCriticality, { color: string; bg: string }> = {
  Critical: { color: "#f87171", bg: "#3b1a1a" },
  High:     { color: "#fb923c", bg: "#2d1f0e" },
  Medium:   { color: "#86efac", bg: "#1f2a1a" },
  Low:      { color: "#7dd3fc", bg: "#0f1f2a" },
};
const VENDOR_CATEGORIES = ["Cloud Provider", "Software Vendor", "Consultant", "Hardware", "Other"];
const ASSET_TYPES = ["Software", "SaaS", "API", "On-Premise", "Hardware"];
const DATA_CLASSIFICATIONS = ["Public", "Internal", "Confidential", "Restricted"];

// ── progress indicator ────────────────────────────────────────────────────────

function StepIndicator({ current, total }: { current: number; total: number }) {
  const labels = ["Request Details", "Vendor", "Software / Asset", "Review & Submit"];
  return (
    <div className="flex items-center gap-2 mb-8">
      {labels.map((label, i) => {
        const step = i + 1;
        const done = step < current;
        const active = step === current;
        return (
          <div key={step} className="flex items-center gap-2">
            <div className="flex flex-col items-center gap-1">
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold"
                style={{
                  background: done ? "#4f46e5" : active ? "#4f46e5" : "#1e2433",
                  color: done || active ? "#fff" : "#64748b",
                }}
              >
                {done ? "✓" : step}
              </div>
              <span className="text-xs whitespace-nowrap" style={{ color: active ? "#818cf8" : "#64748b" }}>
                {label}
              </span>
            </div>
            {i < total - 1 && (
              <div className="h-px mb-5" style={{ width: 40, background: step < current ? "#4f46e5" : "#1e2433" }} />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── field helpers ─────────────────────────────────────────────────────────────

function Field({ label, required, error, children }: {
  label: string; required?: boolean; error?: string; children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-sm font-medium" style={{ color: "#f1f5f9" }}>
        {label}{required && <span className="text-red-400 ml-1">*</span>}
      </label>
      {children}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

const inputStyle = {
  background: "#131720", border: "0.5px solid #1e2433", borderRadius: 8,
  color: "#f1f5f9", padding: "8px 12px", fontSize: 14, outline: "none", width: "100%",
} as React.CSSProperties;

const textareaStyle = { ...inputStyle, minHeight: 80, resize: "vertical" as const };

// ── steps ─────────────────────────────────────────────────────────────────────

function Step1({
  state, update, errors,
}: { state: WizardState; update: (p: Partial<WizardState>) => void; errors: Record<string, string> }) {
  return (
    <div className="flex flex-col gap-4">
      <Field label="Title" required error={errors.title}>
        <input style={inputStyle} value={state.title} onChange={(e) => update({ title: e.target.value })} placeholder="e.g. Slack Workspace Integration" />
      </Field>
      <Field label="Description">
        <textarea style={textareaStyle} value={state.description} onChange={(e) => update({ description: e.target.value })} placeholder="What is this software and what will it be used for?" />
      </Field>
      <Field label="Business Justification">
        <textarea style={textareaStyle} value={state.business_justification} onChange={(e) => update({ business_justification: e.target.value })} placeholder="Why is this software needed?" />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Requester Name" required error={errors.requester_name}>
          <input style={inputStyle} value={state.requester_name} onChange={(e) => update({ requester_name: e.target.value })} />
        </Field>
        <Field label="Requester Email" required error={errors.requester_email}>
          <input style={inputStyle} type="email" value={state.requester_email} onChange={(e) => update({ requester_email: e.target.value })} />
        </Field>
      </div>
      <Field label="Criticality" required error={errors.criticality}>
        <div className="flex gap-2">
          {CRITS.map((c) => {
            const col = CRIT_COLORS[c];
            const active = state.criticality === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => update({ criticality: c })}
                className="px-3 py-1.5 rounded text-sm font-medium transition-colors"
                style={{
                  background: active ? col.bg : "#131720",
                  border: `0.5px solid ${active ? col.color : "#1e2433"}`,
                  color: active ? col.color : "#64748b",
                }}
              >
                {c}
              </button>
            );
          })}
        </div>
      </Field>
      <Field label="ServiceNow Ticket ID">
        <input style={inputStyle} value={state.servicenow_reference} onChange={(e) => update({ servicenow_reference: e.target.value })} placeholder="Optional" />
      </Field>
    </div>
  );
}

function Step2({
  state, update, errors,
}: { state: WizardState; update: (p: Partial<WizardState>) => void; errors: Record<string, string> }) {
  const handleVendorSelect = useCallback(async (id: number) => {
    update({ vendorId: id, vendorData: null });
    try {
      const v = await getVendor(id);
      update({ vendorData: v });
    } catch { /* show nothing extra */ }
  }, [update]);

  return (
    <div className="flex flex-col gap-4">
      {/* Mode toggle */}
      <div className="flex gap-2">
        {(["find", "create"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => update({ vendorMode: m, vendorId: null, vendorData: null })}
            className="px-4 py-2 rounded text-sm font-medium"
            style={{
              background: state.vendorMode === m ? "#4f46e5" : "#131720",
              border: "0.5px solid #1e2433",
              color: state.vendorMode === m ? "#fff" : "#64748b",
            }}
          >
            {m === "find" ? "Find existing vendor" : "Create new vendor"}
          </button>
        ))}
      </div>

      {state.vendorMode === "find" ? (
        <>
          <VendorCombobox value={state.vendorId} onChange={handleVendorSelect} error={errors.vendor} />
          {state.vendorData && (
            <div className="p-3 rounded" style={{ background: "#1e2433", border: "0.5px solid #1e2433" }}>
              <p className="text-sm font-medium" style={{ color: "#f1f5f9" }}>{state.vendorData.name}</p>
              <p className="text-xs mt-1" style={{ color: "#64748b" }}>
                Criticality: <span style={{ color: "#818cf8" }}>{state.vendorData.criticality}</span>
                {state.vendorData.risk_score != null && (
                  <span className="ml-3">Risk score: <span style={{ color: "#818cf8" }}>{state.vendorData.risk_score}</span></span>
                )}
              </p>
            </div>
          )}
        </>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Vendor Name" required error={errors.newVendorName}>
            <input style={inputStyle} value={state.newVendorName} onChange={(e) => update({ newVendorName: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Category">
              <select style={inputStyle} value={state.newVendorCategory} onChange={(e) => update({ newVendorCategory: e.target.value })}>
                {VENDOR_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Country">
              <input style={inputStyle} value={state.newVendorCountry} onChange={(e) => update({ newVendorCountry: e.target.value })} />
            </Field>
          </div>
          <Field label="Contact Email" required error={errors.newVendorEmail}>
            <input style={inputStyle} type="email" value={state.newVendorEmail} onChange={(e) => update({ newVendorEmail: e.target.value })} />
          </Field>
        </div>
      )}
    </div>
  );
}

function Step3({
  state, update, errors,
}: { state: WizardState; update: (p: Partial<WizardState>) => void; errors: Record<string, string> }) {
  const [assetSearch, setAssetSearch] = useState("");
  const [assetResults, setAssetResults] = useState<Asset[]>([]);
  const searchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (state.assetMode !== "find") return;
    if (searchRef.current) clearTimeout(searchRef.current);
    searchRef.current = setTimeout(() => {
      getAssets({
        search: assetSearch || undefined,
        vendor_id: state.vendorId ?? undefined,
        limit: 20,
      })
        .then((r) => setAssetResults(r.items))
        .catch(() => {});
    }, 300);
    return () => { if (searchRef.current) clearTimeout(searchRef.current); };
  }, [assetSearch, state.assetMode, state.vendorId]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        {(["find", "create"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => update({ assetMode: m, assetId: null })}
            className="px-4 py-2 rounded text-sm font-medium"
            style={{
              background: state.assetMode === m ? "#4f46e5" : "#131720",
              border: "0.5px solid #1e2433",
              color: state.assetMode === m ? "#fff" : "#64748b",
            }}
          >
            {m === "find" ? "Find existing asset" : "Create new asset"}
          </button>
        ))}
      </div>

      {state.assetMode === "find" ? (
        <div className="flex flex-col gap-2">
          <Field label="Search assets" error={errors.asset}>
            <input
              style={inputStyle}
              placeholder="Type to search…"
              value={assetSearch}
              onChange={(e) => setAssetSearch(e.target.value)}
            />
          </Field>
          <div className="flex flex-col gap-1 max-h-60 overflow-y-auto">
            {assetResults.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => update({ assetId: a.id })}
                className="text-left px-3 py-2 rounded text-sm transition-colors"
                style={{
                  background: state.assetId === a.id ? "#4f46e5" : "#131720",
                  border: `0.5px solid ${state.assetId === a.id ? "#4f46e5" : "#1e2433"}`,
                  color: state.assetId === a.id ? "#fff" : "#f1f5f9",
                }}
              >
                <span className="font-medium">{a.name}</span>
                <span className="ml-2 text-xs" style={{ color: state.assetId === a.id ? "#c7d2fe" : "#64748b" }}>
                  {a.type} · v{a.version ?? "?"}
                </span>
              </button>
            ))}
            {assetResults.length === 0 && (
              <p className="text-xs text-center py-4" style={{ color: "#64748b" }}>No assets found</p>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Asset Name" required error={errors.newAssetName}>
            <input style={inputStyle} value={state.newAssetName} onChange={(e) => update({ newAssetName: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Type">
              <select style={inputStyle} value={state.newAssetType} onChange={(e) => update({ newAssetType: e.target.value })}>
                {ASSET_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Version" required error={errors.newAssetVersion}>
              <input style={inputStyle} value={state.newAssetVersion} onChange={(e) => update({ newAssetVersion: e.target.value })} placeholder="e.g. 4.2.1" />
            </Field>
          </div>
          <Field label="Data Classification">
            <select style={inputStyle} value={state.newAssetClassification} onChange={(e) => update({ newAssetClassification: e.target.value })}>
              {DATA_CLASSIFICATIONS.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
        </div>
      )}
    </div>
  );
}

function Step4({ state, update }: { state: WizardState; update: (p: Partial<WizardState>) => void }) {
  const hasVendor = state.vendorMode === "find" ? !!state.vendorId : !!state.newVendorName;
  const hasAsset = state.assetMode === "find" ? !!state.assetId : !!state.newAssetName;

  return (
    <div className="flex flex-col gap-4">
      <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
        <h3 className="text-sm font-semibold mb-3" style={{ color: "#818cf8" }}>Request Details</h3>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt style={{ color: "#64748b" }}>Title</dt><dd style={{ color: "#f1f5f9" }}>{state.title}</dd>
          <dt style={{ color: "#64748b" }}>Criticality</dt><dd style={{ color: "#f1f5f9" }}>{state.criticality}</dd>
          <dt style={{ color: "#64748b" }}>Requester</dt><dd style={{ color: "#f1f5f9" }}>{state.requester_name} ({state.requester_email})</dd>
          {state.servicenow_reference && (
            <><dt style={{ color: "#64748b" }}>ServiceNow</dt><dd style={{ color: "#f1f5f9" }}>{state.servicenow_reference}</dd></>
          )}
        </dl>
      </div>

      <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
        <h3 className="text-sm font-semibold mb-3" style={{ color: "#818cf8" }}>Vendor</h3>
        <p className="text-sm" style={{ color: "#f1f5f9" }}>
          {state.vendorMode === "find"
            ? state.vendorData?.name ?? `Vendor ID ${state.vendorId}`
            : `New: ${state.newVendorName} (${state.newVendorCategory})`}
        </p>
      </div>

      <div className="p-4 rounded" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
        <h3 className="text-sm font-semibold mb-3" style={{ color: "#818cf8" }}>Software / Asset</h3>
        <p className="text-sm" style={{ color: "#f1f5f9" }}>
          {state.assetMode === "find"
            ? `Asset ID ${state.assetId}`
            : `New: ${state.newAssetName} v${state.newAssetVersion} (${state.newAssetType})`}
        </p>
      </div>

      {hasVendor && hasAsset && (
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={state.auto_scan}
            onChange={(e) => update({ auto_scan: e.target.checked })}
            className="w-4 h-4 accent-indigo-500"
          />
          <span className="text-sm" style={{ color: "#f1f5f9" }}>
            Automatically start security scan after submission
          </span>
        </label>
      )}
    </div>
  );
}

// ── main ──────────────────────────────────────────────────────────────────────

export default function NewRequestPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [state, setState] = useState<WizardState>(INITIAL);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const update = useCallback((patch: Partial<WizardState>) => {
    setState((s) => ({ ...s, ...patch }));
    setErrors({});
  }, []);

  function validateStep(s: number): Record<string, string> {
    const e: Record<string, string> = {};
    if (s === 1) {
      if (!state.title.trim()) e.title = "Title is required";
      if (!state.requester_name.trim()) e.requester_name = "Name is required";
      if (!state.requester_email.trim()) e.requester_email = "Email is required";
      if (!state.criticality) e.criticality = "Select a criticality level";
    }
    if (s === 2) {
      if (state.vendorMode === "find" && !state.vendorId) e.vendor = "Select or create a vendor";
      if (state.vendorMode === "create") {
        if (!state.newVendorName.trim()) e.newVendorName = "Vendor name is required";
        if (!state.newVendorEmail.trim()) e.newVendorEmail = "Contact email is required";
      }
    }
    if (s === 3) {
      if (state.assetMode === "find" && !state.assetId) e.asset = "Select or create an asset";
      if (state.assetMode === "create") {
        if (!state.newAssetName.trim()) e.newAssetName = "Asset name is required";
        if (!state.newAssetVersion.trim()) e.newAssetVersion = "Version is required";
      }
    }
    return e;
  }

  function next() {
    const e = validateStep(step);
    if (Object.keys(e).length > 0) { setErrors(e); return; }
    setStep((s) => s + 1);
  }

  async function submit() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      let vendorId = state.vendorId;
      let assetId = state.assetId;

      if (state.vendorMode === "create") {
        const v = await createVendor({
          name: state.newVendorName,
          criticality: state.criticality || "Medium",
          status: "Active",
          category: state.newVendorCategory as VendorCategory,
          country: state.newVendorCountry || null,
          primary_contact_email: state.newVendorEmail,
          website: null,
          primary_contact_name: null,
          notes: null,
        });
        vendorId = v.id;
      }

      if (state.assetMode === "create") {
        const a = await createAsset({
          vendor_id: vendorId!,
          name: state.newAssetName,
          type: state.newAssetType as AssetType,
          version: state.newAssetVersion,
          description: null,
          owner: null,
          license_expiry: null,
          data_classification: state.newAssetClassification as DataClassification,
        });
        assetId = a.id;
      }

      await createApplicationRequest({
        title: state.title,
        description: state.description || null,
        requester_name: state.requester_name,
        requester_email: state.requester_email,
        business_justification: state.business_justification || null,
        servicenow_reference: state.servicenow_reference || null,
        criticality: state.criticality as RequestCriticality,
        vendor_id: vendorId,
        asset_id: assetId,
        auto_scan: state.auto_scan,
      });

      router.push("/requests");
    } catch (e: unknown) {
      setSubmitError(e instanceof Error ? e.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="flex flex-col items-center min-h-screen p-8"
      style={{ background: "#0f1117" }}
    >
      <div className="w-full max-w-2xl">
        <div className="mb-6">
          <h1 className="text-xl font-semibold" style={{ color: "#f1f5f9" }}>New Application Request</h1>
        </div>

        <StepIndicator current={step} total={4} />

        <div className="p-6 rounded mb-6" style={{ background: "#131720", border: "0.5px solid #1e2433" }}>
          {step === 1 && <Step1 state={state} update={update} errors={errors} />}
          {step === 2 && <Step2 state={state} update={update} errors={errors} />}
          {step === 3 && <Step3 state={state} update={update} errors={errors} />}
          {step === 4 && <Step4 state={state} update={update} />}
        </div>

        {submitError && <p className="text-sm text-red-400 mb-4">{submitError}</p>}

        <div className="flex justify-between">
          <Button
            onClick={() => setStep((s) => s - 1)}
            style={{ background: "transparent", border: "0.5px solid #1e2433", color: "#64748b" }}
            disabled={step === 1}
          >
            Back
          </Button>
          {step < 4 ? (
            <Button onClick={next}>Next</Button>
          ) : (
            <Button onClick={submit} disabled={submitting}>
              {submitting ? "Submitting…" : "Submit Request"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
