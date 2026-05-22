import type {
  ApplicationRequest,
  ApplicationRequestDetail,
  Assessment,
  AssessmentStatus,
  AssessmentTemplate,
  AssessmentTemplateDetail,
  AssessmentType,
  Asset,
  AssetVulnerability,
  AuditLog,
  CSVImportResult,
  DashboardData,
  EnrichmentSuggestion,
  OSINTResult,
  OSINTRollup,
  PaginatedResponse,
  RequestCriticality,
  RequestHistory,
  Risk,
  RiskCategory,
  RiskStatus,
  SecurityScanResult,
  TemplateQuestion,
  TemplateQuestionType,
  Vendor,
  VendorCategory,
  VendorCriticality,
  VendorProfile,
  VendorStatus,
} from "./types";

export async function fetchApi<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  if (!res.ok) {
    let message: string;
    try {
      const body = await res.json();
      message = typeof body?.detail === "string" ? body.detail : JSON.stringify(body);
    } catch {
      message = (await res.text()) || `Request failed with status ${res.status}`;
    }
    throw new Error(message);
  }
  if (res.status === 204) {
    return undefined as unknown as T;
  }
  return res.json() as Promise<T>;
}

// --- Vendors ---

export interface VendorFilters {
  search?: string;
  criticality?: VendorCriticality;
  status?: VendorStatus;
  category?: VendorCategory;
  limit?: number;
  offset?: number;
}

export function getVendors(filters: VendorFilters = {}): Promise<PaginatedResponse<Vendor>> {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.criticality) params.set("criticality", filters.criticality);
  if (filters.status) params.set("status", filters.status);
  if (filters.category) params.set("category", filters.category);
  if (filters.limit != null) params.set("limit", String(filters.limit));
  if (filters.offset != null) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return fetchApi(`/api/v1/vendors${qs ? `?${qs}` : ""}`);
}

export function getVendor(id: number): Promise<Vendor> {
  return fetchApi(`/api/v1/vendors/${id}`);
}

export function getVendorProfile(id: number): Promise<VendorProfile> {
  return fetchApi(`/api/v1/vendors/${id}/profile`);
}

export function createVendor(data: Omit<Vendor, "id" | "risk_score" | "created_at" | "updated_at">): Promise<Vendor> {
  return fetchApi("/api/v1/vendors", { method: "POST", body: JSON.stringify(data) });
}

export function updateVendor(id: number, data: Partial<Omit<Vendor, "id" | "created_at" | "updated_at">>): Promise<Vendor> {
  return fetchApi(`/api/v1/vendors/${id}`, { method: "PUT", body: JSON.stringify(data) });
}

export function deleteVendor(id: number): Promise<void> {
  return fetchApi(`/api/v1/vendors/${id}`, { method: "DELETE" });
}

export function importVendorsCSV(file: File): Promise<CSVImportResult> {
  const form = new FormData();
  form.append("file", file);
  return fetchApi("/api/v1/vendors/import/csv", {
    method: "POST",
    headers: {},
    body: form,
  });
}

// --- Assets ---

export interface AssetFilters {
  vendor_id?: number;
  type?: string;
  data_classification?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export function getAssets(filters: AssetFilters = {}): Promise<PaginatedResponse<Asset>> {
  const params = new URLSearchParams();
  if (filters.vendor_id != null) params.set("vendor_id", String(filters.vendor_id));
  if (filters.type) params.set("type", filters.type);
  if (filters.data_classification) params.set("data_classification", filters.data_classification);
  if (filters.search) params.set("search", filters.search);
  if (filters.limit != null) params.set("limit", String(filters.limit));
  if (filters.offset != null) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return fetchApi(`/api/v1/assets${qs ? `?${qs}` : ""}`);
}

export function getAsset(id: number): Promise<Asset> {
  return fetchApi(`/api/v1/assets/${id}`);
}

export function createAsset(data: Omit<Asset, "id" | "created_at" | "updated_at">): Promise<Asset> {
  return fetchApi("/api/v1/assets", { method: "POST", body: JSON.stringify(data) });
}

export function updateAsset(id: number, data: Partial<Omit<Asset, "id" | "vendor_id" | "created_at" | "updated_at">>): Promise<Asset> {
  return fetchApi(`/api/v1/assets/${id}`, { method: "PUT", body: JSON.stringify(data) });
}

export function deleteAsset(id: number): Promise<void> {
  return fetchApi(`/api/v1/assets/${id}`, { method: "DELETE" });
}

// --- Risks ---

export interface RiskFilters {
  vendor_id?: number;
  asset_id?: number;
  status?: RiskStatus;
  category?: RiskCategory;
  search?: string;
  limit?: number;
  offset?: number;
}

export function getRisks(filters: RiskFilters = {}): Promise<PaginatedResponse<Risk>> {
  const params = new URLSearchParams();
  if (filters.vendor_id != null) params.set("vendor_id", String(filters.vendor_id));
  if (filters.asset_id != null) params.set("asset_id", String(filters.asset_id));
  if (filters.status) params.set("status", filters.status);
  if (filters.category) params.set("category", filters.category);
  if (filters.search) params.set("search", filters.search);
  if (filters.limit != null) params.set("limit", String(filters.limit));
  if (filters.offset != null) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return fetchApi(`/api/v1/risks${qs ? `?${qs}` : ""}`);
}

export function getRisk(id: number): Promise<Risk> {
  return fetchApi(`/api/v1/risks/${id}`);
}

export function createRisk(data: Omit<Risk, "id" | "risk_score" | "vendor_name" | "created_at" | "updated_at">): Promise<Risk> {
  return fetchApi("/api/v1/risks", { method: "POST", body: JSON.stringify(data) });
}

export function updateRisk(id: number, data: Partial<Omit<Risk, "id" | "vendor_id" | "risk_score" | "vendor_name" | "created_at" | "updated_at">>): Promise<Risk> {
  return fetchApi(`/api/v1/risks/${id}`, { method: "PUT", body: JSON.stringify(data) });
}

export function deleteRisk(id: number): Promise<void> {
  return fetchApi(`/api/v1/risks/${id}`, { method: "DELETE" });
}

// --- Assessments ---

export interface AssessmentFilters {
  vendor_id?: number;
  type?: AssessmentType;
  status?: AssessmentStatus;
  limit?: number;
  offset?: number;
}

export function getAssessments(filters: AssessmentFilters = {}): Promise<PaginatedResponse<Assessment>> {
  const params = new URLSearchParams();
  if (filters.vendor_id != null) params.set("vendor_id", String(filters.vendor_id));
  if (filters.type) params.set("type", filters.type);
  if (filters.status) params.set("status", filters.status);
  if (filters.limit != null) params.set("limit", String(filters.limit));
  if (filters.offset != null) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return fetchApi(`/api/v1/assessments${qs ? `?${qs}` : ""}`);
}

export function getAssessment(id: number): Promise<Assessment> {
  return fetchApi(`/api/v1/assessments/${id}`);
}

export function createAssessment(data: {
  vendor_id: number;
  asset_id?: number | null;
  type: AssessmentType;
  due_date?: string | null;
  assigned_to?: string | null;
}): Promise<Assessment> {
  return fetchApi("/api/v1/assessments", { method: "POST", body: JSON.stringify(data) });
}

export function updateAssessment(id: number, data: {
  status?: AssessmentStatus;
  due_date?: string | null;
  assigned_to?: string | null;
}): Promise<Assessment> {
  return fetchApi(`/api/v1/assessments/${id}`, { method: "PUT", body: JSON.stringify(data) });
}

export function deleteAssessment(id: number): Promise<void> {
  return fetchApi(`/api/v1/assessments/${id}`, { method: "DELETE" });
}

export function sendAssessment(id: number): Promise<Assessment> {
  return fetchApi(`/api/v1/assessments/${id}/send`, { method: "POST" });
}

export function getPublicAssessment(token: string): Promise<Assessment> {
  return fetchApi(`/api/v1/public/assessments/${token}`);
}

export function submitPublicAssessment(token: string, answers: Record<string, string>): Promise<Assessment> {
  return fetchApi(`/api/v1/public/assessments/${token}/submit`, {
    method: "POST",
    body: JSON.stringify({ answers }),
  });
}

// --- Dashboard ---

export function getDashboard(): Promise<DashboardData> {
  return fetchApi("/api/v1/dashboard");
}

// --- Audit Logs ---

export interface AuditLogFilters {
  entity_type?: string;
  entity_id?: number;
  action?: string;
  from_date?: string;
  to_date?: string;
  limit?: number;
  offset?: number;
}

export function getAuditLogs(filters: AuditLogFilters = {}): Promise<PaginatedResponse<AuditLog>> {
  const params = new URLSearchParams();
  if (filters.entity_type) params.set("entity_type", filters.entity_type);
  if (filters.entity_id != null) params.set("entity_id", String(filters.entity_id));
  if (filters.action) params.set("action", filters.action);
  if (filters.from_date) params.set("from_date", filters.from_date);
  if (filters.to_date) params.set("to_date", filters.to_date);
  if (filters.limit != null) params.set("limit", String(filters.limit));
  if (filters.offset != null) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return fetchApi(`/api/v1/audit-logs${qs ? `?${qs}` : ""}`);
}

// --- Assessment Templates ---

export interface AssessmentTemplateFilters {
  type?: AssessmentType;
  criticality?: VendorCriticality;
  is_base_template?: boolean;
  is_active?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}

export function getAssessmentTemplates(filters: AssessmentTemplateFilters = {}): Promise<PaginatedResponse<AssessmentTemplate>> {
  const params = new URLSearchParams();
  if (filters.type) params.set("type", filters.type);
  if (filters.criticality) params.set("criticality", filters.criticality);
  if (filters.is_base_template != null) params.set("is_base_template", String(filters.is_base_template));
  if (filters.is_active != null) params.set("is_active", String(filters.is_active));
  if (filters.search) params.set("search", filters.search);
  if (filters.limit != null) params.set("limit", String(filters.limit));
  if (filters.offset != null) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return fetchApi(`/api/v1/assessment-templates${qs ? `?${qs}` : ""}`);
}

export function getAssessmentTemplate(id: number): Promise<AssessmentTemplateDetail> {
  return fetchApi(`/api/v1/assessment-templates/${id}`);
}

export interface TemplateQuestionPayload {
  sort_order: number;
  title: string;
  description?: string | null;
  type: TemplateQuestionType;
  options?: string[] | null;
  required: boolean;
}

export interface AssessmentTemplateCreatePayload {
  name: string;
  description?: string | null;
  criticality?: VendorCriticality | null;
  type: AssessmentType;
  questions: TemplateQuestionPayload[];
}

export function createAssessmentTemplate(data: AssessmentTemplateCreatePayload): Promise<AssessmentTemplateDetail> {
  return fetchApi("/api/v1/assessment-templates", { method: "POST", body: JSON.stringify(data) });
}

export function updateAssessmentTemplate(id: number, data: {
  name?: string;
  description?: string | null;
  criticality?: VendorCriticality | null;
  is_active?: boolean;
}): Promise<AssessmentTemplateDetail> {
  return fetchApi(`/api/v1/assessment-templates/${id}`, { method: "PUT", body: JSON.stringify(data) });
}

export function deleteAssessmentTemplate(id: number): Promise<void> {
  return fetchApi(`/api/v1/assessment-templates/${id}`, { method: "DELETE" });
}

export function duplicateAssessmentTemplate(id: number): Promise<AssessmentTemplateDetail> {
  return fetchApi(`/api/v1/assessment-templates/${id}/duplicate`, { method: "POST" });
}

export function replaceTemplateQuestions(id: number, questions: TemplateQuestionPayload[]): Promise<AssessmentTemplateDetail> {
  return fetchApi(`/api/v1/assessment-templates/${id}/questions`, { method: "PUT", body: JSON.stringify(questions) });
}

// --- Security Intelligence ---

export function triggerSecurityScan(assetId: number): Promise<{ message: string }> {
  return fetchApi(`/api/v1/assets/${assetId}/security-scan`, { method: "POST" });
}

export function getSecurityScanStatus(assetId: number): Promise<SecurityScanResult[]> {
  return fetchApi(`/api/v1/assets/${assetId}/security-scan/status`);
}

export function getVulnerabilities(assetId: number): Promise<AssetVulnerability[]> {
  return fetchApi(`/api/v1/assets/${assetId}/vulnerabilities`);
}

// --- Vendor OSINT ---

export function triggerOsintScan(vendorId: number): Promise<{ message: string }> {
  return fetchApi(`/api/v1/vendors/${vendorId}/osint-scan`, { method: "POST" });
}

export function getOsintStatus(vendorId: number): Promise<OSINTResult[]> {
  return fetchApi(`/api/v1/vendors/${vendorId}/osint-scan/status`);
}

export function getOsintRollup(vendorId: number): Promise<OSINTRollup> {
  return fetchApi(`/api/v1/vendors/${vendorId}/osint`);
}

export function getEnrichmentSuggestions(vendorId: number): Promise<EnrichmentSuggestion[]> {
  return fetchApi(`/api/v1/vendors/${vendorId}/enrichment-suggestions`);
}

export function applyEnrichment(
  vendorId: number,
  fields: Record<string, string>,
): Promise<{ applied: Record<string, unknown> }> {
  return fetchApi(`/api/v1/vendors/${vendorId}/apply-enrichment`, {
    method: "POST",
    body: JSON.stringify({ fields }),
  });
}

export function triggerBulkOsintScan(
  onlyUnchecked = true,
): Promise<{ message: string; vendor_ids: number[]; count: number }> {
  return fetchApi(`/api/v1/vendors/osint-scan/bulk?only_unchecked=${onlyUnchecked}`, {
    method: "POST",
  });
}

// --- Application Requests ---

export interface ApplicationRequestCreatePayload {
  title: string;
  description?: string | null;
  requester_name: string;
  requester_email: string;
  business_justification?: string | null;
  servicenow_reference?: string | null;
  criticality: RequestCriticality;
  vendor_id?: number | null;
  asset_id?: number | null;
  assigned_to?: string | null;
  auto_scan?: boolean;
}

export interface ApplicationRequestUpdatePayload {
  title?: string;
  description?: string | null;
  requester_name?: string;
  requester_email?: string;
  business_justification?: string | null;
  servicenow_reference?: string | null;
  criticality?: string;
  vendor_id?: number | null;
  asset_id?: number | null;
  assigned_to?: string | null;
  approver?: string | null;
}

export interface ApplicationRequestFilters {
  search?: string;
  status?: string;
  criticality?: string;
  assigned_to?: string;
  limit?: number;
  offset?: number;
}

export function getApplicationRequests(
  filters: ApplicationRequestFilters = {},
): Promise<PaginatedResponse<ApplicationRequest>> {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.status) params.set("status", filters.status);
  if (filters.criticality) params.set("criticality", filters.criticality);
  if (filters.assigned_to) params.set("assigned_to", filters.assigned_to);
  if (filters.limit != null) params.set("limit", String(filters.limit));
  if (filters.offset != null) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return fetchApi(`/api/v1/application-requests${qs ? `?${qs}` : ""}`);
}

export function getApplicationRequest(id: number): Promise<ApplicationRequestDetail> {
  return fetchApi(`/api/v1/application-requests/${id}`);
}

export function createApplicationRequest(payload: ApplicationRequestCreatePayload): Promise<ApplicationRequest> {
  return fetchApi("/api/v1/application-requests", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateApplicationRequest(id: number, payload: ApplicationRequestUpdatePayload): Promise<ApplicationRequest> {
  return fetchApi(`/api/v1/application-requests/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function changeRequestStatus(
  id: number,
  payload: { to_status: string; changed_by: string; comment?: string },
): Promise<ApplicationRequest> {
  return fetchApi(`/api/v1/application-requests/${id}/status`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function approveRequest(
  id: number,
  payload: { approver: string; changed_by: string; comment?: string },
): Promise<ApplicationRequest> {
  return fetchApi(`/api/v1/application-requests/${id}/approve`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function rejectRequest(
  id: number,
  payload: { reason: string; changed_by: string },
): Promise<ApplicationRequest> {
  return fetchApi(`/api/v1/application-requests/${id}/reject`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function rescanRequest(id: number): Promise<void> {
  return fetchApi(`/api/v1/application-requests/${id}/rescan`, { method: "POST" });
}

export function getRequestHistory(id: number): Promise<RequestHistory[]> {
  return fetchApi(`/api/v1/application-requests/${id}/history`);
}
