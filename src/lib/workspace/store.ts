"use client";

import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_ASSESSMENTS, type Assessment } from "@/lib/assessments";
import { DEFAULT_REQUESTS, type ServiceRequest } from "@/lib/requests";
import { invoicesWithAppliedCredits, type CreditMemo } from "@/lib/credit-memos";
import { invoiceSaveErrorMessage } from "@/lib/retention";
import {
  ASSESSMENTS_STORAGE_KEY,
  ASSESSMENTS_STORAGE_KEY_LEGACY,
} from "@/lib/assessments";
import {
  CUSTOMERS_STORAGE_KEY,
  DEFAULT_CUSTOMERS,
  displayName,
  jobMarksCustomerActive,
  markCustomersActiveFromJobs,
  type Customer,
  type CustomerNote,
  type Site,
} from "@/lib/customers";
import {
  DEFAULT_INVOICES,
  INVOICES_STORAGE_KEY,
  type Invoice,
} from "@/lib/invoices";
import { partsInvoiceIdPrefix } from "@/lib/invoice-job-reuse";
import { DEFAULT_QUOTES, QUOTES_STORAGE_KEY, type Quote } from "@/lib/quotes";
import type { ServiceAgreement } from "@/lib/service-agreements-core";
import { paneAvailabilityRange } from "@/lib/job-pane-availability";
import {
  DEFAULT_JOBS,
  dayOfBoardSeedJobs,
  SCHEDULE_STORAGE_KEY,
  SCHEDULE_STORAGE_KEY_LEGACY,
  SCHEDULE_STORAGE_KEY_LEGACY_V0,
  SCHEDULE_STORAGE_KEY_LEGACY_V1,
  type Job,
} from "@/lib/schedule";
import { keepSavedVisitStretches } from "@/lib/schedule";
import {
  blankWorkspaceSettings,
  DEFAULT_SETTINGS,
  UNREADY_SETTINGS,
  SETTINGS_STORAGE_KEY,
  type WorkspaceSettings,
} from "@/lib/settings";
import {
  clearInviteToken,
  clearJoinRole,
  clearSignupMeta,
  INVITE_TOKEN_KEY,
  JOIN_ROLE_KEY,
  JOIN_SLUG_KEY,
  parseJoinMembershipRole,
  readInviteToken,
  readJoinRole,
  readSignupMeta,
  stashInviteToken,
  type JoinMembershipRole,
} from "@/lib/auth/pending-signup";
import { isDemoSeedOrgSlug } from "@/lib/ids";
import {
  CONTACT_FORM_SLUG_TAKEN,
  contactFormSlugSaveError,
} from "@/lib/contact-form-slug";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  hidePayRowsForTechnician,
  TEAM_MEMBER_PUBLIC_COLUMNS,
} from "@/lib/team-pay";
import {
  canWriteTeamPay,
  memberRowWithoutPay,
  persistTeamMembers,
} from "@/lib/workspace/team-member-persist";
import {
  changedFields,
  clearOwnVersionSteps,
  followOwnWrites,
  forgetRecord,
  confirmLostWrites,
  onlyOwnVersionsSince,
  saveVersionedFields,
  type VersionedSaveResult,
  stable,
  rememberOwnWrite,
  rememberTriedValues,
  rememberUnsentEdit,
  type RecordEdit,
  clearPendingCreate,
  deletedSaveNotice,
  expectedVersion,
  isDuplicateWrite,
  mergeActivityEntries,
  mergeObjectFields,
  mergeTagLists,
  pendingCreate,
  reconcileChangedFields,
  rememberPendingCreate,
  rememberServerCopy,
  rememberVersionStep,
  SAVE_RETRY_LIMIT,
  serverCopy,
  settingsSaveReply,
  staleSaveNotice,
  versionOf,
  withVersion,
} from "@/lib/workspace/save-if-unchanged";
import { readTable, techJobRow } from "@/lib/workspace/price-free";
import {
  bindVisitOfflineScope,
  browserIsOffline,
  cacheTodayVisitJobs,
  clearVisitOfflineCache,
  clearVisitOfflineServiceWorker,
  conflictNote,
  deleteVisitPhotoBlob,
  dropMissingVisitPhotos,
  dropStaleVisitJobs,
  dropVisitOfflineJob,
  isLocalVisitPhoto,
  hasVisitOfflineCache,
  jobHasLocalVisitPhotos,
  listCachedVisitJobs,
  listPendingVisitJobs,
  listRefusedVisitJobs,
  markVisitJobConflict,
  markVisitJobRefused,
  markVisitJobSynced,
  mergeOfflineVisitWork,
  techAssignedToJob,
  overlayVisitOfflineJobs,
  readVisitOfflineRecord,
  readVisitOfflineScope,
  readVisitOfflineWorkspace,
  readVisitPhotoBlob,
  rememberVisitJob,
  restoreLocalVisitPhotos,
  saveVisitOfflineWorkspace,
  saveVisitPhotoBlob,
  visitOfflineCacheEnabled,
  visitOfflineConflict,
} from "@/lib/visit-offline";
import {
  DEFAULT_CREWS,
  DEFAULT_MEMBERS,
  TEAM_STORAGE_KEY,
  TEAM_STORAGE_KEY_LEGACY,
  TEAM_STORAGE_KEY_LEGACY_V0,
  TEAM_STORAGE_KEY_LEGACY_V1,
  type Crew,
  type TeamMember,
} from "@/lib/team";
import {
  emitWorkspaceChange,
  emitWorkspaceReady,
  WORKSPACE_CHANGE_EVENT,
  WORKSPACE_READY_EVENT,
} from "@/lib/workspace/events";
import {
  assessmentFromRow,
  assessmentToRow,
  requestFromRow,
  requestToRow,
  crewFromRow,
  crewToRow,
  agreementFromRow,
  agreementToRow,
  customerFromRows,
  customerToRow,
  creditMemoFromRow,
  invoiceFromRow,
  invoiceToRow,
  jobFromRow,
  jobToRow,
  memberFromRow,
  noteFromRow,
  paymentFromRow,
  noteToRow,
  applyOfficeApprovalRow,
  quoteFromRow,
  quoteToRow,
  settingsFromJson,
  siteFromRow,
  siteToRow,
  invoiceTableRow,
  mergeCustomerStaff,
  mergeInvoiceStaff,
  mergeJobStaff,
  mergeQuoteStaff,
  mergeSiteStaff,
  customerStaffToRow,
  customerProfileFromStaff,
  siteStaffToRow,
  jobStaffToRow,
  quoteStaffToRow,
  invoiceStaffToRow,
} from "@/lib/workspace/mappers";
import {
  loadOneStaff,
  loadStaffMaps,
  updateInvoiceStaff,
  updateJobStaff,
  updateStaffRows,
} from "@/lib/workspace/staff-rows";
import {
  emptyDomainScope,
  fullDomainScope,
  type DomainLoadScope,
  type IdScope,
  type InvoiceScope,
  type JobScope,
} from "@/lib/workspace/load-scope";
import {
  dashboardInsightsPlan,
  portalCustomerScope,
  screenLoadPlan,
  type ScreenLoadPlan,
} from "@/lib/workspace/screen-plan";
import {
  can,
  isFieldTech,
  isOfficeOrAbove,
  parseMembershipRole,
  type MembershipRole,
} from "@/lib/permissions";
import {
  DEFAULT_PAYMENTS,
  type InvoicePayment,
  type InvoicePaymentInput,
} from "@/lib/payments";

export type WorkspaceState = {
  ready: boolean;
  loading: boolean;
  error: string | null;
  orgId: string | null;
  orgName: string | null;
  orgSlug: string | null;
  userId: string | null;
  userEmail: string | null;
  /** Live membership role from `organization_members.role`. */
  membershipRole: MembershipRole | null;
  /**
   * True when the signed-in user is a linked portal customer without
   * organization membership (customer-scoped RLS only).
   */
  portalOnly: boolean;
  /** True when a platform operator support session is driving this org. */
  supportActive: boolean;
  customers: Customer[];
  members: TeamMember[];
  crews: Crew[];
  jobs: Job[];
  quotes: Quote[];
  invoices: Invoice[];
  /** Credit memos. Office sees drafts; portal sees issued memos only. */
  creditMemos: import("@/lib/credit-memos").CreditMemo[];
  /** When true, issued credits do not reduce JobsFlow balances. */
  quickBooksConnected: boolean;
  /** Invoice ids whose books send is queued or in flight in this tab. */
  quickBooksSendingInvoiceIds: string[];
  /** Payments received against invoices (office members only; RLS). */
  payments: InvoicePayment[];
  assessments: Assessment[];
  requests: ServiceRequest[];
  settings: WorkspaceSettings;
  updatedAt: string | null;
  /** Invoice save problem to show the office (conflict, permission, error). */
  saveNotice: string | null;
  /** Labels of records whose last queued save failed and can be retried. */
  failedSaveLabels: string[];
};

const EMPTY: WorkspaceState = {
  ready: false,
  loading: false,
  error: null,
  orgId: null,
  orgName: null,
  orgSlug: null,
  userId: null,
  userEmail: null,
  membershipRole: null,
  portalOnly: false,
  supportActive: false,
  customers: [],
  members: [],
  crews: [],
  jobs: [],
  quotes: [],
  invoices: [],
  creditMemos: [],
  quickBooksConnected: false,
  quickBooksSendingInvoiceIds: [],
  payments: [],
  assessments: [],
  requests: [],
  settings: UNREADY_SETTINGS,
  updatedAt: null,
  saveNotice: null,
  failedSaveLabels: [],
};

let state: WorkspaceState = { ...EMPTY };
let bootPromise: Promise<void> | null = null;
/** Job ids this tab has tried to add. Cleared with the rest of workspace memory. */
const jobsThisTabTriedToAdd = new Set<string>();
let lastInviteAcceptError: string | null = null;

/** Invite accept failure from the last boot, if a member still loaded their workspace. */
export function takeInviteAcceptError(): string | null {
  const value = lastInviteAcceptError;
  lastInviteAcceptError = null;
  return value;
}
let realtimeChannel: RealtimeChannel | null = null;
let supabaseRef: SupabaseClient | null = null;
let screenLoadKey: string | null = null;
let screenLoadStatus: "idle" | "loading" | "ready" | "error" = "idle";
let screenLoadError: string | null = null;
let screenLoadToken = 0;
let screenLoadSnapshot: {
  key: string | null;
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
} = { key: null, status: "idle", error: null };

type DashboardInsightsStatus = "idle" | "loading" | "ready" | "error";
let dashboardInsightsStatus: DashboardInsightsStatus = "idle";
let dashboardInsightsError: string | null = null;
let dashboardInsightsToken = 0;
let dashboardInsightsScreenToken = 0;
let dashboardInsightsOrgId: string | null = null;
let dashboardInsightsLoadedAt = 0;
let dashboardInsightsPromise: Promise<void> | null = null;
const DASHBOARD_INSIGHTS_STALE_MS = 5 * 60 * 1000;
let dashboardInsightsSnapshot: {
  status: DashboardInsightsStatus;
  error: string | null;
} = { status: "idle", error: null };

function refreshDashboardInsightsSnapshot() {
  const staleOrg =
    dashboardInsightsStatus === "ready" &&
    dashboardInsightsOrgId !== state.orgId;
  dashboardInsightsSnapshot = {
    status: staleOrg ? "idle" : dashboardInsightsStatus,
    error: staleOrg ? null : dashboardInsightsError,
  };
}

function refreshScreenLoadSnapshot() {
  screenLoadSnapshot = {
    key: screenLoadKey,
    status: screenLoadStatus,
    error: screenLoadError,
  };
}

const SKIP_ROWS = Promise.resolve({ data: [] as Record<string, unknown>[], error: null });

type FilterQuery = {
  eq: (column: string, value: string) => FilterQuery;
  in: (column: string, values: string[]) => FilterQuery;
  gte: (column: string, value: string) => FilterQuery;
  lte: (column: string, value: string) => FilterQuery;
  or: (filters: string) => FilterQuery;
  order: (column: string) => FilterQuery;
  maybeSingle: () => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
} & PromiseLike<{ data: unknown; error: { message?: string } | null }>;

function asRows(data: unknown): Record<string, unknown>[] {
  if (!data) return [];
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  return [data as Record<string, unknown>];
}

function applyIdScope(query: FilterQuery, scope: IdScope, customerColumn = "customer_id"): FilterQuery | null {
  if (scope.kind === "none") return null;
  if (scope.kind === "all") return query;
  if (scope.kind === "id") return query.eq("id", scope.id);
  if (scope.kind === "customer") return query.eq(customerColumn, scope.customerId);
  if (!scope.ids.length) return null;
  return query.in("id", scope.ids);
}

function applyJobScope(query: FilterQuery, scope: JobScope): FilterQuery | null {
  if (scope.kind === "none") return null;
  if (scope.kind === "all") return query;
  if (scope.kind === "id") return query.eq("id", scope.id);
  if (scope.kind === "ids") {
    if (!scope.ids.length) return null;
    return query.in("id", scope.ids);
  }
  if (scope.kind === "date") return query.eq("date", scope.date);
  if (scope.kind === "date-or-on-demand") {
    return query.or(`date.eq.${scope.date},on_demand.eq.true`);
  }
  if (scope.kind === "range") return query.gte("date", scope.from).lte("date", scope.to);
  if (scope.kind === "range-or-on-demand") {
    return query.or(
      `and(date.gte.${scope.from},date.lte.${scope.to}),on_demand.eq.true`,
    );
  }
  if (scope.kind === "customer") return query.eq("customer_id", scope.customerId);
  if (scope.kind === "series") {
    if (!scope.seriesIds.length) return null;
    const ids = scope.seriesIds.join(",");
    return query.or(`series_id.in.(${ids}),id.in.(${ids})`);
  }
  return query.eq("overage_invoice_pending", "true");
}

function applyInvoiceScope(query: FilterQuery, scope: InvoiceScope): FilterQuery | null {
  if (scope.kind === "none") return null;
  if (scope.kind === "all") return query;
  if (scope.kind === "id") return query.eq("id", scope.id);
  if (scope.kind === "ids") {
    if (!scope.ids.length) return null;
    return query.in("id", scope.ids);
  }
  if (scope.kind === "customer") return query.eq("customer_id", scope.customerId);
  if (scope.kind === "job") return query.eq("job_id", scope.jobId);
  return query.eq("status", "draft");
}

async function runScopedSelect(
  sb: SupabaseClient,
  table: string,
  orgId: string,
  apply: (query: FilterQuery) => FilterQuery | null,
  options?: { order?: string; maybeSingle?: boolean },
): Promise<{ data: Record<string, unknown>[]; error: { message?: string } | null }> {
  let query = sb
    .from(readTable(table, state.membershipRole))
    .select("*")
    .eq("organization_id", orgId) as unknown as FilterQuery;
  const next = apply(query);
  if (!next) return { data: [], error: null };
  query = next;
  if (options?.order) query = query.order(options.order);
  if (options?.maybeSingle) {
    const result = await query.maybeSingle();
    return { data: asRows(result.data), error: result.error };
  }
  const result = await query;
  return { data: asRows(result.data), error: result.error };
}

const MIGRATE_FLAG = "proflow.supabase.migrated.v1";
const LOCAL_PREVIEW_KEY = "proflow.localPreview.session.v1";

type LocalPreviewSnapshot = {
  customers: Customer[];
  jobs: Job[];
  invoices: Invoice[];
  quotes: Quote[];
  settings?: WorkspaceSettings;
};

function readLocalPreviewSnapshot(): LocalPreviewSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(LOCAL_PREVIEW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalPreviewSnapshot>;
    if (!Array.isArray(parsed.customers) || !Array.isArray(parsed.jobs)) {
      return null;
    }
    return {
      customers: parsed.customers,
      jobs: parsed.jobs,
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
      quotes: Array.isArray(parsed.quotes) ? parsed.quotes : [],
      settings: parsed.settings,
    };
  } catch {
    return null;
  }
}

function writeLocalPreviewSnapshot() {
  if (typeof window === "undefined") return;
  if (!state.ready || state.orgId) return;
  const payload: LocalPreviewSnapshot = {
    customers: state.customers,
    jobs: state.jobs,
    invoices: state.invoices,
    quotes: state.quotes,
    settings: state.settings,
  };
  window.sessionStorage.setItem(LOCAL_PREVIEW_KEY, JSON.stringify(payload));
}

/**
 * Rows changed in this tab after a load started must survive that load.
 * The clock advances on local writes; loads snapshot it after pending saves land.
 */
let localRowClock = 0;
const localRowTouched = new Map<string, number>();
const localRowRemoved = new Map<string, number>();
let applyingLoadedRows = false;

const LOCAL_ROW_COLLECTIONS = [
  "customers",
  "members",
  "crews",
  "jobs",
  "quotes",
  "invoices",
  "creditMemos",
  "payments",
  "assessments",
  "requests",
] as const;

function rowKey(collection: string, id: string) {
  return `${collection}:${id}`;
}

function noteLocalRowWrites(
  before: WorkspaceState,
  patch: Partial<WorkspaceState>,
) {
  for (const collection of LOCAL_ROW_COLLECTIONS) {
    const nextRows = patch[collection];
    if (!Array.isArray(nextRows)) continue;
    const prevRows = before[collection] as Array<{ id: string }>;
    const prevById = new Map(prevRows.map((row) => [row.id, row]));
    const nextIds = new Set<string>();
    for (const row of nextRows as Array<{ id?: string }>) {
      if (!row?.id) continue;
      nextIds.add(row.id);
      const previous = prevById.get(row.id);
      if (!previous || JSON.stringify(previous) !== JSON.stringify(row)) {
        localRowClock += 1;
        localRowTouched.set(rowKey(collection, row.id), localRowClock);
        localRowRemoved.delete(rowKey(collection, row.id));
      }
    }
    for (const row of prevRows) {
      if (!nextIds.has(row.id)) {
        localRowClock += 1;
        localRowRemoved.set(rowKey(collection, row.id), localRowClock);
      }
    }
  }
}

function setState(patch: Partial<WorkspaceState>, detail = "all") {
  if (!applyingLoadedRows) noteLocalRowWrites(state, patch);
  state = { ...state, ...patch, updatedAt: new Date().toISOString() };
  writeLocalPreviewSnapshot();
  emitWorkspaceChange(detail);
}

export function getWorkspaceState(): WorkspaceState {
  return state;
}

/** Stable not-ready snapshot for SSR and the hydration pass. */
export function getServerWorkspaceState(): WorkspaceState {
  return EMPTY;
}

export function subscribeWorkspace(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => onStoreChange();
  window.addEventListener(WORKSPACE_CHANGE_EVENT, handler);
  window.addEventListener(WORKSPACE_READY_EVENT, handler);
  return () => {
    window.removeEventListener(WORKSPACE_CHANGE_EVENT, handler);
    window.removeEventListener(WORKSPACE_READY_EVENT, handler);
  };
}

function requireOrg(): string {
  if (!state.orgId) throw new Error("No organization loaded");
  return state.orgId;
}

function client(): SupabaseClient {
  if (!supabaseRef) supabaseRef = createClient();
  return supabaseRef;
}

/** The signed-in browser client, for stores that keep their own tables. */
export function workspaceClient(): SupabaseClient {
  return client();
}

/** Test hook: drive workspace reads through a fake Supabase client. */
export function setWorkspaceClientForTests(next: SupabaseClient | null) {
  supabaseRef = next;
}

export function getScreenLoadState(): {
  key: string | null;
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
} {
  return screenLoadSnapshot;
}

const SERVER_SCREEN_LOAD_STATE = {
  key: null,
  status: "idle" as const,
  error: null,
};

let paneAvailabilitySnapshot: {
  key: string | null;
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
} = { key: null, status: "idle", error: null };
let paneAvailabilityToken = 0;

const SERVER_PANE_AVAILABILITY_STATE = {
  key: null,
  status: "idle" as const,
  error: null,
};

function setPaneAvailability(
  key: string | null,
  status: "idle" | "loading" | "ready" | "error",
  error: string | null,
) {
  paneAvailabilitySnapshot = { key, status, error };
  emitWorkspaceChange();
}

export function getPaneAvailabilityState(): {
  key: string | null;
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
} {
  return paneAvailabilitySnapshot;
}

export function getServerPaneAvailabilityState(): {
  key: string | null;
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
} {
  return SERVER_PANE_AVAILABILITY_STATE;
}

/** Load jobs for every date the schedule pane can offer, plus on-demand jobs. */
export async function loadPaneAvailabilityJobs(jobId: string): Promise<void> {
  const job = state.jobs.find((item) => item.id === jobId);
  const key = job ? `${jobId}:${job.date}` : jobId;
  if (!state.orgId) {
    setPaneAvailability(key, "ready", null);
    return;
  }
  const token = ++paneAvailabilityToken;
  setPaneAvailability(key, "loading", null);
  try {
    let current = job;
    if (!current) {
      const oneScope: DomainLoadScope = {
        ...emptyDomainScope(),
        jobs: { kind: "id", id: jobId },
      };
      const loadClock = await beginStoreLoad(oneScope);
      if (token !== paneAvailabilityToken) return;
      const one = await loadDomain(state.orgId, oneScope);
      if (token !== paneAvailabilityToken) return;
      applyLoadedDomain(
        one,
        {
          key,
          scope: oneScope,
          replace: {},
          invoicesComplete: false,
        },
        oneScope,
        loadClock,
      );
      current = state.jobs.find((item) => item.id === jobId);
    }
    if (!current) {
      setPaneAvailability(key, "error", "Could not load this job's other dates.");
      return;
    }
    const range = paneAvailabilityRange(current.date);
    const readyKey = `${jobId}:${current.date}`;
    const scope: DomainLoadScope = {
      ...emptyDomainScope(),
      jobs: { kind: "range-or-on-demand", from: range.from, to: range.to },
    };
    const loadClock = await beginStoreLoad(scope);
    if (token !== paneAvailabilityToken) return;
    const domain = await loadDomain(state.orgId, scope);
    if (token !== paneAvailabilityToken) return;
    applyLoadedDomain(
      domain,
      {
        key: readyKey,
        scope,
        replace: {},
        invoicesComplete: false,
      },
      scope,
      loadClock,
    );
    setPaneAvailability(readyKey, "ready", null);
  } catch (error) {
    if (token !== paneAvailabilityToken) return;
    setPaneAvailability(
      key,
      "error",
      error instanceof Error
        ? error.message
        : "Could not load availability for this job.",
    );
  }
}

export function getDashboardInsightsState(): {
  status: DashboardInsightsStatus;
  error: string | null;
} {
  return dashboardInsightsSnapshot;
}

const SERVER_DASHBOARD_INSIGHTS_STATE = {
  status: "idle" as const,
  error: null,
};

export function getServerDashboardInsightsState(): {
  status: DashboardInsightsStatus;
  error: string | null;
} {
  return SERVER_DASHBOARD_INSIGHTS_STATE;
}

export function dashboardInsightsSettled(): Promise<void> {
  return dashboardInsightsPromise ?? Promise.resolve();
}

export function getServerScreenLoadState(): {
  key: string | null;
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
} {
  return SERVER_SCREEN_LOAD_STATE;
}

async function loadMembershipRole(
  orgId: string,
  userId: string,
): Promise<MembershipRole | null> {
  const { data, error } = await client()
    .from("organization_members")
    .select("role")
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return parseMembershipRole((data as { role?: string } | null)?.role);
}

async function loadTeamMemberRows(sb: SupabaseClient, orgId: string) {
  const visible = await sb
    .from("team_members_visible")
    .select("*")
    .eq("organization_id", orgId);
  if (!visible.error) return visible;
  // Pay columns are not selectable on the base table. Office pay comes from
  // team_members_visible. This fallback keeps the workspace load working.
  return sb
    .from("team_members")
    .select(TEAM_MEMBER_PUBLIC_COLUMNS)
    .eq("organization_id", orgId);
}

async function loadDomain(orgId: string, scope: DomainLoadScope = fullDomainScope()) {
  const sb = client();
  const customerIdsForChildren =
    scope.customers.kind === "id"
      ? [scope.customers.id]
      : scope.customers.kind === "ids"
        ? scope.customers.ids
        : scope.customers.kind === "customer"
          ? [scope.customers.customerId]
          : null;
  const childCustomerFilter = (query: FilterQuery) => {
    if (!scope.sites && !scope.notes && !scope.agreements && scope.customers.kind === "none") {
      return null;
    }
    if (scope.customers.kind === "all") return query;
    if (customerIdsForChildren) {
      if (!customerIdsForChildren.length) return null;
      return query.in("customer_id", customerIdsForChildren);
    }
    return query;
  };

  const quoteScope: IdScope | { kind: "job"; jobId: string } = scope.quotes;
  const [
    customersRes,
    sitesRes,
    notesRes,
    agreementsRes,
    membersRes,
    crewsRes,
    jobsRes,
    quotesRes,
    officeApprovalsRes,
    invoicesRes,
    creditMemosRes,
    creditMemoStaffRes,
    quickBooksRes,
    paymentsRes,
    assessmentsRes,
    requestsRes,
    orgRes,
  ] = await Promise.all([
    runScopedSelect(sb, "customers", orgId, (query) => applyIdScope(query, scope.customers), {
      maybeSingle: scope.customers.kind === "id",
    }),
    scope.sites
      ? runScopedSelect(sb, "sites", orgId, childCustomerFilter, { order: "sort_index" })
      : SKIP_ROWS,
    scope.notes
      ? runScopedSelect(sb, "customer_notes", orgId, childCustomerFilter)
      : SKIP_ROWS,
    scope.agreements
      ? runScopedSelect(sb, "service_agreements", orgId, childCustomerFilter)
      : SKIP_ROWS,
    scope.members ? loadTeamMemberRows(sb, orgId) : SKIP_ROWS,
    scope.crews
      ? sb.from("crews").select("*").eq("organization_id", orgId)
      : SKIP_ROWS,
    runScopedSelect(sb, "jobs", orgId, (query) => applyJobScope(query, scope.jobs), {
      maybeSingle: scope.jobs.kind === "id",
    }),
    runScopedSelect(sb, "quotes", orgId, (query) => {
      if (quoteScope.kind === "job") return query.eq("job_id", quoteScope.jobId);
      return applyIdScope(query, quoteScope);
    }, { maybeSingle: quoteScope.kind === "id" }),
    scope.quotes.kind === "none"
      ? SKIP_ROWS
      : runScopedSelect(sb, "quote_office_approvals", orgId, (query) => {
          if (scope.quotes.kind === "id") return query.eq("quote_id", scope.quotes.id);
          return query;
        }),
    runScopedSelect(sb, "invoices", orgId, (query) => applyInvoiceScope(query, scope.invoices), {
      maybeSingle: scope.invoices.kind === "id",
    }),
    scope.creditMemos
      ? sb.from("credit_memos").select("*").eq("organization_id", orgId)
      : SKIP_ROWS,
    scope.creditMemos
      ? sb.from("credit_memo_staff").select("*").eq("organization_id", orgId)
      : SKIP_ROWS,
    scope.invoices.kind === "none" && !scope.creditMemos
      ? Promise.resolve({ data: false, error: null })
      : sb.rpc("org_quickbooks_connected", { p_org: orgId }),
    scope.payments
      ? runScopedSelect(sb, "payments", orgId, (query) => {
          if (scope.invoices.kind === "id") return query.eq("invoice_id", scope.invoices.id);
          return query;
        })
      : SKIP_ROWS,
    runScopedSelect(sb, "assessments", orgId, (query) => applyIdScope(query, scope.assessments), {
      maybeSingle: scope.assessments.kind === "id",
    }),
    runScopedSelect(sb, "requests", orgId, (query) => applyIdScope(query, scope.requests), {
      maybeSingle: scope.requests.kind === "id",
    }),
    scope.organization
      ? sb.from("organizations").select("id,name,slug,settings,seeded_at,version").eq("id", orgId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const loadedCustomerIds = customersRes.data.map((row) => String(row.id));
  const loadedSiteIds = sitesRes.data.map((row) => String(row.id));
  const loadedJobIds = jobsRes.data.map((row) => String(row.id));
  const loadedQuoteIds = quotesRes.data.map((row) => String(row.id));
  const loadedInvoiceIds = invoicesRes.data.map((row) => String(row.id));
  const staff = await loadStaffMaps(sb, orgId, {
    customers: scope.customers.kind === "none" ? "none" : scope.customers.kind === "all" ? "all" : loadedCustomerIds,
    sites: scope.sites ? (scope.customers.kind === "all" ? "all" : loadedSiteIds) : "none",
    quotes: scope.quotes.kind === "none" ? "none" : scope.quotes.kind === "all" ? "all" : loadedQuoteIds,
    jobs: scope.jobs.kind === "none" ? "none" : scope.jobs.kind === "all" ? "all" : loadedJobIds,
    invoices: scope.invoices.kind === "none" ? "none" : scope.invoices.kind === "all" ? "all" : loadedInvoiceIds,
  });

  const agreementsMissing =
    Boolean(agreementsRes.error) &&
    /service_agreements|schema cache|does not exist/i.test(
      agreementsRes.error?.message || "",
    );
  const requestsMissing =
    Boolean(requestsRes.error) &&
    /requests|schema cache|does not exist/i.test(
      requestsRes.error?.message || "",
    );

  const firstError =
    customersRes.error ||
    sitesRes.error ||
    notesRes.error ||
    (agreementsMissing ? null : agreementsRes.error) ||
    membersRes.error ||
    crewsRes.error ||
    jobsRes.error ||
    quotesRes.error ||
    officeApprovalsRes.error ||
    invoicesRes.error ||
    creditMemosRes.error ||
    paymentsRes.error ||
    assessmentsRes.error ||
    (requestsMissing ? null : requestsRes.error) ||
    orgRes.error;
  if (firstError) throw firstError;

  // Members read the organization row. Portal customers cannot: the portal
  // policy is gone, and get_portal_organization returns only the keys the
  // portal shows.
  let orgRow = orgRes.data as {
    name?: string;
    slug?: string;
    settings?: unknown;
    seeded_at?: string | null;
    version?: number | null;
  } | null;
  if (!orgRow && scope.organization) {
    // Techs read the shop without its rates and markups.
    const techOrg = await sb
      .from("organizations_no_prices")
      .select("id,name,slug,settings,seeded_at,version")
      .eq("id", orgId)
      .maybeSingle();
    if (techOrg.error) throw techOrg.error;
    orgRow = techOrg.data as typeof orgRow;
  }
  if (!orgRow) {
    const portalOrg = await sb.rpc("get_portal_organization", { p_org_id: orgId });
    if (portalOrg.error) throw portalOrg.error;
    if (portalOrg.data && typeof portalOrg.data === "object") {
      orgRow = portalOrg.data as typeof orgRow;
    }
  }

  const sitesByCustomer = new Map<string, ReturnType<typeof siteFromRow>[]>();
  for (const row of sitesRes.data ?? []) {
    const siteRow = row as Record<string, unknown>;
    const site = siteFromRow(
      mergeSiteStaff(siteRow, staff.sites.get(String(siteRow.id))),
    );
    const customerId = String((row as { customer_id: string }).customer_id);
    const list = sitesByCustomer.get(customerId) ?? [];
    list.push(site);
    sitesByCustomer.set(customerId, list);
  }

  const notesByCustomer = new Map<string, ReturnType<typeof noteFromRow>[]>();
  for (const row of notesRes.data ?? []) {
    const note = noteFromRow(row as Record<string, unknown>);
    const customerId = String((row as { customer_id: string }).customer_id);
    const list = notesByCustomer.get(customerId) ?? [];
    list.push(note);
    notesByCustomer.set(customerId, list);
  }

  const agreementsByCustomer = new Map<
    string,
    NonNullable<ReturnType<typeof agreementFromRow>>[]
  >();
  if (!agreementsMissing) {
    for (const row of agreementsRes.data ?? []) {
      const agreement = agreementFromRow(row as Record<string, unknown>);
      if (!agreement) continue;
      const customerId = String((row as { customer_id: string }).customer_id);
      const list = agreementsByCustomer.get(customerId) ?? [];
      list.push(agreement);
      agreementsByCustomer.set(customerId, list);
    }
  }

  const customers = (customersRes.data ?? []).map((row) => {
    const id = String((row as { id: string }).id);
    return {
      ...customerFromRows(
        mergeCustomerStaff(
          row as Record<string, unknown>,
          staff.customers.get(id),
        ),
        sitesByCustomer.get(id) ?? [],
        notesByCustomer.get(id) ?? [],
        agreementsByCustomer.get(id) ?? [],
      ),
      sitesLoaded: scope.sites,
      notesLoaded: scope.notes,
      agreementsLoaded: scope.agreements && !agreementsMissing,
    };
  });

  return {
    customers,
    members: (membersRes.data ?? []).map((row) =>
      memberFromRow(row as Record<string, unknown>),
    ),
    crews: (crewsRes.data ?? []).map((row) =>
      crewFromRow(row as Record<string, unknown>),
    ),
    jobs: (jobsRes.data ?? []).map((row) => {
      const jobRow = row as Record<string, unknown>;
      return jobFromRow(mergeJobStaff(jobRow, staff.jobs.get(String(jobRow.id))));
    }),
    quotes: (() => {
      const approvals = new Map<string, Record<string, unknown>>();
      for (const row of officeApprovalsRes.data ?? []) {
        const record = row as Record<string, unknown>;
        if (typeof record.quote_id === "string") {
          approvals.set(record.quote_id, record);
        }
      }
      return (quotesRes.data ?? []).map((row) => {
        const quoteRow = row as Record<string, unknown>;
        const quote = quoteFromRow(
          mergeQuoteStaff(quoteRow, staff.quotes.get(String(quoteRow.id))),
        );
        return applyOfficeApprovalRow(quote, approvals.get(quote.id) ?? null);
      });
    })(),
    ...(() => {
      const staffByMemo = new Map<string, Record<string, unknown>>();
      if (!creditMemoStaffRes.error) {
        for (const staffRow of creditMemoStaffRes.data ?? []) {
          const record = staffRow as Record<string, unknown>;
          if (typeof record.credit_memo_id === "string") {
            staffByMemo.set(record.credit_memo_id, record);
          }
        }
      }
      const creditMemos: CreditMemo[] = (creditMemosRes.data ?? []).map((row) => {
        const memoRow = row as Record<string, unknown>;
        return creditMemoFromRow(memoRow, staffByMemo.get(String(memoRow.id)) ?? null);
      });
      const quickBooksConnected = quickBooksRes.data === true;
      const invoices = (invoicesRes.data ?? []).map((row) => {
        const invoiceRow = row as Record<string, unknown>;
        return invoiceFromRow(
          mergeInvoiceStaff(invoiceRow, staff.invoices.get(String(invoiceRow.id))),
        );
      });
      return {
        creditMemos,
        quickBooksConnected,
        invoices: invoicesWithAppliedCredits(invoices, creditMemos, quickBooksConnected),
      };
    })(),
    payments: (paymentsRes.data ?? []).map((row) =>
      paymentFromRow(row as Record<string, unknown>),
    ),
    assessments: (assessmentsRes.data ?? []).map((row) =>
      assessmentFromRow(row as Record<string, unknown>),
    ),
    requests: requestsMissing
      ? []
      : (requestsRes.data ?? []).map((row) =>
          requestFromRow(row as Record<string, unknown>),
        ),
    orgName: orgRow?.name ?? "Jobsflow",
    orgSlug: orgRow?.slug ?? null,
    settings: {
      ...settingsFromJson(orgRow?.settings),
      version:
        typeof orgRow?.version === "number" && Number.isFinite(orgRow.version)
          ? orgRow.version
          : 1,
    },
    seededAt: orgRow?.seeded_at ?? null,
  };
}

function readLocalPayload<T>(keys: string[]): T | null {
  if (typeof window === "undefined") return null;
  for (const key of keys) {
    const raw = window.localStorage.getItem(key);
    if (!raw) continue;
    try {
      return JSON.parse(raw) as T;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function gatherSeedOrMigrate(): {
  customers: Customer[];
  members: TeamMember[];
  crews: Crew[];
  jobs: Job[];
  quotes: Quote[];
  invoices: Invoice[];
  assessments: Assessment[];
  requests: ServiceRequest[];
  settings: WorkspaceSettings;
  fromLocal: boolean;
} {
  const migrated =
    typeof window !== "undefined" &&
    window.localStorage.getItem(MIGRATE_FLAG) === "1";

  if (!migrated) {
    const customersLocal = readLocalPayload<{ customers?: Customer[] }>([
      CUSTOMERS_STORAGE_KEY,
      "proflow.customers.v1",
    ]);
    const teamLocal = readLocalPayload<{
      members?: TeamMember[];
      crews?: Crew[];
    }>([
      TEAM_STORAGE_KEY,
      TEAM_STORAGE_KEY_LEGACY,
      TEAM_STORAGE_KEY_LEGACY_V1,
      TEAM_STORAGE_KEY_LEGACY_V0,
    ]);
    const scheduleLocal = readLocalPayload<{ jobs?: Job[] }>([
      SCHEDULE_STORAGE_KEY,
      SCHEDULE_STORAGE_KEY_LEGACY,
      SCHEDULE_STORAGE_KEY_LEGACY_V1,
      SCHEDULE_STORAGE_KEY_LEGACY_V0,
    ]);
    const quotesLocal = readLocalPayload<{ quotes?: Quote[] }>([
      QUOTES_STORAGE_KEY,
    ]);
    const invoicesLocal = readLocalPayload<{ invoices?: Invoice[] }>([
      INVOICES_STORAGE_KEY,
    ]);
    const assessmentsLocal = readLocalPayload<{ assessments?: Assessment[] }>([
      ASSESSMENTS_STORAGE_KEY,
      ASSESSMENTS_STORAGE_KEY_LEGACY,
    ]);
    const settingsLocal = readLocalPayload<Partial<WorkspaceSettings>>([
      SETTINGS_STORAGE_KEY,
    ]);

    const hasLocal = Boolean(
      customersLocal?.customers?.length ||
        teamLocal?.members?.length ||
        scheduleLocal?.jobs?.length ||
        quotesLocal?.quotes?.length ||
        invoicesLocal?.invoices?.length ||
        assessmentsLocal?.assessments?.length,
    );

    if (hasLocal) {
      return {
        customers: customersLocal?.customers?.length
          ? customersLocal.customers
          : DEFAULT_CUSTOMERS,
        members: teamLocal?.members?.length ? teamLocal.members : DEFAULT_MEMBERS,
        crews: teamLocal?.crews?.length ? teamLocal.crews : DEFAULT_CREWS,
        jobs: scheduleLocal?.jobs?.length ? scheduleLocal.jobs : DEFAULT_JOBS,
        quotes: quotesLocal?.quotes?.length ? quotesLocal.quotes : DEFAULT_QUOTES,
        invoices: invoicesLocal?.invoices?.length
          ? invoicesLocal.invoices
          : DEFAULT_INVOICES,
        assessments: assessmentsLocal?.assessments?.length
          ? assessmentsLocal.assessments
          : DEFAULT_ASSESSMENTS,
        requests: DEFAULT_REQUESTS,
        settings: { ...DEFAULT_SETTINGS, ...settingsLocal },
        fromLocal: true,
      };
    }
  }

  return {
    customers: DEFAULT_CUSTOMERS,
    members: DEFAULT_MEMBERS,
    crews: DEFAULT_CREWS,
    jobs: DEFAULT_JOBS,
    quotes: DEFAULT_QUOTES,
    invoices: DEFAULT_INVOICES,
    assessments: DEFAULT_ASSESSMENTS,
    requests: DEFAULT_REQUESTS,
    settings: DEFAULT_SETTINGS,
    fromLocal: false,
  };
}

async function persistSeed(
  orgId: string,
  seed: ReturnType<typeof gatherSeedOrMigrate>,
  membershipRole: MembershipRole | null,
) {
  const sb = client();

  const customerRows = seed.customers.map((c) => customerToRow(c, orgId));
  const siteRows = seed.customers.flatMap((c) =>
    c.sites.map((site, index) => siteToRow(site, c.id, orgId, index)),
  );
  const noteRows = seed.customers.flatMap((c) =>
    c.notes.map((note) => noteToRow(note, c.id, orgId)),
  );
  const agreementRows = seed.customers.flatMap((c) =>
    (c.agreements ?? []).map((agreement) => agreementToRow(agreement, orgId)),
  );

  const writes = [
    customerRows.length
      ? sb.from("customers").upsert(customerRows, { onConflict: "id" })
      : null,
    siteRows.length
      ? sb.from("sites").upsert(siteRows, { onConflict: "id" })
      : null,
    noteRows.length
      ? sb.from("customer_notes").upsert(noteRows, { onConflict: "id" })
      : null,
    agreementRows.length
      ? sb.from("service_agreements").upsert(agreementRows, { onConflict: "id" })
      : null,
    seed.members.length
      ? persistTeamMembers(sb as never, orgId, seed.members, [], membershipRole).then(
          () => ({ error: null }),
        )
      : null,
    seed.crews.length
      ? sb
          .from("crews")
          .upsert(
            seed.crews.map((c) => crewToRow(c, orgId)),
            { onConflict: "id" },
          )
      : null,
    seed.jobs.length
      ? sb
          .from("jobs")
          .upsert(
            seed.jobs.map((j) => jobToRow(j, orgId)),
            { onConflict: "id" },
          )
      : null,
    seed.quotes.length
      ? sb
          .from("quotes")
          .upsert(
            seed.quotes.map((q) => quoteToRow(q, orgId)),
            { onConflict: "id" },
          )
      : null,
    seed.invoices.length
      ? sb
          .from("invoices")
          .upsert(
            seed.invoices.map((i) => invoiceTableRow(i, orgId)),
            { onConflict: "id" },
          )
      : null,
    seed.assessments.length
      ? sb
          .from("assessments")
          .upsert(
            seed.assessments.map((a) => assessmentToRow(a, orgId)),
            { onConflict: "id" },
          )
      : null,
    seed.requests.length
      ? sb
          .from("requests")
          .upsert(
            seed.requests.map((request) => requestToRow(request, orgId)),
            { onConflict: "id" },
          )
          .then((result) => {
            // Hosted DBs without the requests migration still boot.
            if (
              result.error &&
              /requests|schema cache|does not exist/i.test(result.error.message)
            ) {
              return { error: null };
            }
            return result;
          })
      : null,
    sb
      .from("organizations")
      .update({
        settings: seed.settings,
        seeded_at: new Date().toISOString(),
        name: seed.settings.businessName || "Jobsflow workspace",
      })
      .eq("id", orgId),
  ];

  const results = await Promise.all(writes.filter(Boolean));
  for (const result of results) {
    if (result && "error" in result && result.error) throw result.error;
  }

  if (seed.customers.length) {
    await updateStaffRows(
      sb,
      "customer_staff",
      "customer_id",
      orgId,
      seed.customers.map((customer) => customerStaffToRow(customer, orgId)),
    );
    const sites = seed.customers.flatMap((customer) => customer.sites);
    if (sites.length) {
      await updateStaffRows(
        sb,
        "site_staff",
        "site_id",
        orgId,
        sites.map((site) => siteStaffToRow(site, orgId)),
      );
    }
  }
  if (seed.jobs.length) {
    await updateStaffRows(
      sb,
      "job_staff",
      "job_id",
      orgId,
      seed.jobs.map((job) => jobStaffToRow(job, orgId)),
    );
  }
  if (seed.quotes.length) {
    await updateStaffRows(
      sb,
      "quote_staff",
      "quote_id",
      orgId,
      seed.quotes.map((quote) => quoteStaffToRow(quote, orgId)),
    );
  }
  if (seed.invoices.length) {
    await updateStaffRows(
      sb,
      "invoice_staff",
      "invoice_id",
      orgId,
      seed.invoices.map((invoice) => invoiceStaffToRow(invoice, orgId)),
    );
  }

  if (typeof window !== "undefined") {
    window.localStorage.setItem(MIGRATE_FLAG, "1");
    // Drop dual-write — localStorage is no longer the source of truth.
    [
      CUSTOMERS_STORAGE_KEY,
      "proflow.customers.v1",
      TEAM_STORAGE_KEY,
      TEAM_STORAGE_KEY_LEGACY,
      TEAM_STORAGE_KEY_LEGACY_V1,
      TEAM_STORAGE_KEY_LEGACY_V0,
      SCHEDULE_STORAGE_KEY,
      SCHEDULE_STORAGE_KEY_LEGACY,
      SCHEDULE_STORAGE_KEY_LEGACY_V1,
      SCHEDULE_STORAGE_KEY_LEGACY_V0,
      QUOTES_STORAGE_KEY,
      INVOICES_STORAGE_KEY,
      ASSESSMENTS_STORAGE_KEY,
      ASSESSMENTS_STORAGE_KEY_LEGACY,
      SETTINGS_STORAGE_KEY,
    ].forEach((key) => window.localStorage.removeItem(key));
  }
}

/** Test hook for a live job update. */
export function applyRemoteJobRowForTests(row: Record<string, unknown>) {
  applyRemoteJobRow(row);
}

function applyRemoteJobRow(row: Record<string, unknown>) {
  if (!row?.id) return;
  const current = state.jobs.find((job) => job.id === row.id);
  const next = jobFromRow(row);
  // Realtime payloads are the jobs row only. Staff notes stay on job_staff.
  if (current) {
    next.internalNotes = current.internalNotes;
    next.visitNotes = current.visitNotes;
    next.diagnoseNotes = current.diagnoseNotes;
    next.accessNotes = current.accessNotes;
    next.activity = current.activity;
    next.customFieldValues = current.customFieldValues;
    next.visits = (next.visits ?? []).map((visit) => ({
      ...visit,
      notes:
        current.visits?.find((item) => item.index === visit.index)?.notes ??
        "",
    }));
    next.visits = keepSavedVisitStretches(current.visits, next.visits);
  }
  const version = versionOf(next);
  if (version != null && state.orgId) {
    const fields = jobSaveFields(jobFromRow(row), state.orgId);
    const priorVersion = versionOf(current) ?? version;
    const prior = serverCopy("jobs", next.id, priorVersion) ?? serverCopy("jobs", next.id, version);
    if (prior) {
      for (const key of [
        "visit_notes",
        "internal_notes",
        "diagnose_notes",
        "access_notes",
        "activity",
        "custom_field_values",
        "visits",
      ]) {
        if (key in prior) fields[key] = prior[key];
      }
    }
    rememberServerCopy("jobs", next.id, version, fields);
  }
  const held = readVisitOfflineRecord(next.id);
  if (held?.refused) resumeAssignedRefusedVisits([next]);
  const kept = readVisitOfflineRecord(next.id);
  if (kept?.pending || kept?.refused) {
    setState(
      {
        jobs: state.jobs.map((job) => (job.id === kept.job.id ? kept.job : job)),
      },
      "jobs",
    );
    return;
  }
  const exists = state.jobs.some((job) => job.id === next.id);
  setState(
    {
      jobs: exists
        ? state.jobs.map((job) =>
            job.id === next.id ? keepPhoneVisitPhotos(job, next) : job,
          )
        : [...state.jobs, next],
    },
    "jobs",
  );
}

const TECH_JOB_POLL_MS = 20_000;
/** Reread this far back, so a save that commits late is not missed. */
const TECH_JOB_POLL_OVERLAP_MS = 10_000;
let stopTechJobPoll: (() => void) | null = null;

/**
 * Live updates carry the whole jobs row, prices included, so Postgres sends
 * techs only deletions. This asks for changed jobs without prices instead.
 */
function startTechJobPoll(orgId: string) {
  let newest: string | null = null;
  let running = false;
  const applied = new Map<string, string>();

  async function poll() {
    if (running || document.visibilityState !== "visible" || browserIsOffline()) return;
    running = true;
    try {
      const jobs = client()
        .from(readTable("jobs", "tech"))
        .select(newest ? "*" : "id, updated_at")
        .eq("organization_id", orgId)
        .order("updated_at", { ascending: false });
      const { data, error } = newest
        ? await jobs.gt(
            "updated_at",
            new Date(Date.parse(newest) - TECH_JOB_POLL_OVERLAP_MS).toISOString(),
          )
        : await jobs.limit(1);
      if (error || state.orgId !== orgId) return;
      if (phoneHasWaitingWork() || failedSaves.size > 0) {
        void workspaceFlushWaitingWork();
      }
      const rows = asRows(data);
      let changed = false;
      const first = newest === null;
      newest = String(rows[0]?.updated_at ?? newest ?? new Date(0).toISOString());
      if (first) return;
      for (const row of rows) {
        const id = String(row.id);
        const updatedAt = String(row.updated_at);
        if (applied.get(id) === updatedAt || rowSavePending("jobs", id)) continue;
        applied.set(id, updatedAt);
        applyRemoteJobRow(row);
        changed = true;
      }
      if (changed) {
        cacheTechVisitJobs(state.jobs);
        void import("@/lib/timesheets")
          .then(({ syncFinishedVisitDrafts }) => syncFinishedVisitDrafts())
          .catch(() => undefined);
      }
    } finally {
      running = false;
    }
  }

  const tick = () => void poll().catch(() => undefined);
  const timer = window.setInterval(tick, TECH_JOB_POLL_MS);
  document.addEventListener("visibilitychange", tick);
  tick();
  stopTechJobPoll = () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", tick);
    stopTechJobPoll = null;
  };
}

function attachRealtime(orgId: string) {
  stopTechJobPoll?.();
  if (isFieldTech(state.membershipRole)) startTechJobPoll(orgId);
  if (realtimeChannel) {
    void client().removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
  realtimeChannel = client()
    .channel(`jobs-org-${orgId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "jobs",
        filter: `organization_id=eq.${orgId}`,
      },
      (payload) => {
        if (payload.eventType === "DELETE") {
          const oldRow = payload.old as { id?: string };
          if (!oldRow?.id) return;
          setState(
            { jobs: state.jobs.filter((job) => job.id !== oldRow.id) },
            "jobs",
          );
          return;
        }
        applyRemoteJobRow(payload.new as Record<string, unknown>);
      },
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "invoices",
        filter: `organization_id=eq.${orgId}`,
      },
      (payload) => {
        if (payload.eventType === "DELETE") {
          const oldRow = payload.old as { id?: string };
          if (!oldRow?.id) return;
          setState(
            { invoices: state.invoices.filter((item) => item.id !== oldRow.id) },
            "invoices",
          );
          return;
        }
        const row = payload.new as Record<string, unknown>;
        if (!row?.id) return;
        const current = state.invoices.find((item) => item.id === row.id);
        const next = invoiceFromRow(row);
        if (current) {
          next.notes = current.notes;
          next.activity = current.activity;
          next.qboPushError = current.qboPushError;
          next.remindersPausedReason = current.remindersPausedReason;
        }
        // Only move forward: ignore echoes and anything older than we hold.
        if (current && (next.version ?? 0) <= (current.version ?? 0)) return;
        putInvoiceInState(next);
        // Payment changes always update the invoice row, so this is how other
        // screens hear about them (payments itself isn't on realtime).
        if (
          (next.amountPaidCents ?? 0) > 0 ||
          state.payments.some((payment) => payment.invoiceId === next.id)
        ) {
          void reloadInvoicePayments(next.id);
        }
      },
    )
    .subscribe();
}

export type EnsureWorkspaceOptions = {
  /** Drop cached workspace and boot again (support enter/exit). */
  force?: boolean;
  /** Prefer this org id when a support session is active. */
  preferOrgId?: string | null;
  /** Prefer this join slug over localStorage / user metadata. */
  preferJoinSlug?: string | null;
  /** Prefer this invite token (creates membership with invite role). */
  preferInviteToken?: string | null;
  /** Join-by-slug membership role (office | tech). Ignored for invites. */
  preferJoinRole?: JoinMembershipRole | null;
  /**
   * When true, a failed join must not fall back to creating a new org.
   * Used right after signup-with-join-code.
   */
  requireJoin?: boolean;
};

async function orgHasNoShopRows(orgId: string): Promise<boolean> {
  const sb = client();
  const [customers, jobs, members] = await Promise.all([
    sb.from("customers").select("id", { count: "exact", head: true }).eq("organization_id", orgId),
    sb.from("jobs").select("id", { count: "exact", head: true }).eq("organization_id", orgId),
    sb.from("team_members").select("id", { count: "exact", head: true }).eq("organization_id", orgId),
  ]);
  if (customers.error || jobs.error || members.error) return false;
  return (customers.count ?? 0) === 0 && (jobs.count ?? 0) === 0 && (members.count ?? 0) === 0;
}

async function markSeededEmpty(orgId: string) {
  const { error } = await client()
    .from("organizations")
    .update({ seeded_at: new Date().toISOString() })
    .eq("id", orgId);
  if (error) throw error;
}

/**
 * Insert Dec 4 day-of board seeds that are missing from this org.
 * Job ids are globally unique — skip any id already owned by another org.
 * Returns only jobs that were newly upserted (empty when nothing to add).
 *
 * Runs off the critical boot path: sequential per-id lookups used to add
 * multi-second stalls on cold deep links for demo orgs.
 */
async function ensureDayOfBoardJobs(
  orgId: string,
  existing: Job[],
): Promise<Job[]> {
  const have = new Set(existing.map((job) => job.id));
  const candidates = dayOfBoardSeedJobs().filter((job) => !have.has(job.id));
  if (!candidates.length) return [];

  const sb = client();
  const candidateIds = candidates.map((job) => job.id);
  const { data: takenRows, error: lookupError } = await sb
    .from("jobs")
    .select("id, organization_id")
    .in("id", candidateIds);
  if (lookupError) return [];

  const ownerById = new Map<string, string>();
  for (const row of takenRows ?? []) {
    ownerById.set(
      String((row as { id: string }).id),
      String((row as { organization_id: string }).organization_id),
    );
  }

  const toInsert = candidates.filter((job) => {
    const owner = ownerById.get(job.id);
    return !owner || owner === orgId;
  });
  if (!toInsert.length) return [];

  const { error } = await sb
    .from("jobs")
    .upsert(
      toInsert.map((job) => jobToRow(job, orgId)),
    );
  if (error) return [];
  try {
    await updateStaffRows(
      sb,
      "job_staff",
      "job_id",
      orgId,
      toInsert.map((job) => jobStaffToRow(job, orgId)),
    );
  } catch {
    return [];
  }
  return toInsert;
}

/**
 * After ready, append day-of seed jobs without replacing in-memory edits.
 * Replacing with the boot-time list would clobber workspaceUpsertJob changes
 * made in the first seconds after UI became interactive (demo orgs only).
 */
function queueDayOfBoardDensify(orgId: string, existing: Job[]) {
  void ensureDayOfBoardJobs(orgId, existing)
    .then((inserted) => {
      if (!inserted.length) return;
      if (state.orgId !== orgId) return;
      const have = new Set(state.jobs.map((job) => job.id));
      const toAdd = inserted.filter((job) => !have.has(job.id));
      if (!toAdd.length) return;
      setState({ jobs: [...state.jobs, ...toAdd] }, "jobs");
    })
    .catch((error) => {
      console.error("[proflow workspace] day-of densify", error);
    });
}

function readDemoMembershipRole(): MembershipRole | null {
  if (typeof window === "undefined") return null;
  return parseMembershipRole(
    window.localStorage.getItem("proflow.demo.membershipRole"),
  );
}

/** Local-preview / walkthrough helper — does not write to Postgres. */
export function setDemoMembershipRole(role: MembershipRole | null) {
  if (typeof window !== "undefined") {
    if (role) {
      window.localStorage.setItem("proflow.demo.membershipRole", role);
    } else {
      window.localStorage.removeItem("proflow.demo.membershipRole");
    }
  }
  setState({ membershipRole: role ?? (state.orgId ? state.membershipRole : "owner") });
}

function techCacheAssignment(): { memberId: string | null; crewIds: string[] } {
  const member = state.members.find(
    (item) => item.authUserId && item.authUserId === state.userId,
  );
  return {
    memberId: member?.id ?? null,
    crewIds: member?.crewIds ?? [],
  };
}

function mergeCachedRows<T extends { id: string }>(live: T[], cached: T[] | undefined): T[] {
  if (!cached?.length) return live;
  if (!live.length) return cached;
  const byId = new Map(cached.map((row) => [row.id, row]));
  for (const row of live) byId.set(row.id, row);
  return [...byId.values()];
}

function rememberTechWorkspace() {
  if (!state.orgId || !state.userId || !isFieldTech(state.membershipRole)) return;
  const cached = readVisitOfflineWorkspace();
  saveVisitOfflineWorkspace({
    orgId: state.orgId,
    userId: state.userId,
    orgName: state.orgName,
    orgSlug: state.orgSlug,
    userEmail: state.userEmail,
    membershipRole: state.membershipRole,
    customers: mergeCachedRows(state.customers, cached?.customers),
    members: mergeCachedRows(state.members, cached?.members),
    crews: mergeCachedRows(state.crews, cached?.crews),
    settings: state.settings,
  });
}

function cacheTechVisitJobs(jobs: Job[]) {
  if (!isFieldTech(state.membershipRole)) return;
  const assigned = techCacheAssignment();
  // Without the roster, caching every visit would keep other techs' jobs.
  if (!assigned.memberId) return;
  cacheTodayVisitJobs(jobs, todayIsoDate(), assigned);
  resumeAssignedRefusedVisits(jobs);
}

function resumeAssignedRefusedVisits(jobs: Job[]) {
  if (!isFieldTech(state.membershipRole)) return;
  const assigned = techCacheAssignment();
  if (!assigned.memberId) return;
  const member = { id: assigned.memberId, crewIds: assigned.crewIds };
  let resumed = false;
  for (const job of jobs) {
    const record = readVisitOfflineRecord(job.id);
    if (!record?.refused) continue;
    if (!techAssignedToJob(job, member)) continue;
    rememberVisitJob(record.job, { pending: true, refused: false });
    resumed = true;
  }
  if (resumed) void flushVisitOfflineQueue();
}

function restoreCachedVisitRows() {
  const snapshot = readVisitOfflineWorkspace();
  const cachedJobs = listCachedVisitJobs();
  if (!snapshot && !cachedJobs.length) return false;
  const jobsById = new Map(state.jobs.map((job) => [job.id, job]));
  for (const job of cachedJobs) {
    if (!jobsById.has(job.id)) jobsById.set(job.id, job);
  }
  setState({
    customers: snapshot
      ? mergeCachedRows(state.customers, snapshot.customers)
      : state.customers,
    members: snapshot
      ? mergeCachedRows(state.members, snapshot.members)
      : state.members,
    crews: snapshot ? mergeCachedRows(state.crews, snapshot.crews) : state.crews,
    jobs: overlayVisitOfflineJobs([...jobsById.values()]),
    settings: snapshot?.settings ?? state.settings,
  });
  return true;
}

function screenUsesVisitCache(): boolean {
  return browserIsOffline() || visitOfflineBootedFromCache;
}

const visitPhotoCopies = new Set<string>();
const visitPhotoUploads = new Set<string>();

function jobHasVisitPhotoCopy(job: Job) {
  return [...(job.beforePhotos || []), ...(job.afterPhotos || [])].some((photo) =>
    visitPhotoCopies.has(photo.id),
  );
}

function visitSaveStillWaiting(job: Job) {
  return (
    jobHasLocalVisitPhotos(job) ||
    jobHasVisitPhotoCopy(job) ||
    failedSaves.has(rowKey("jobs", job.id))
  );
}

function settleVisitJob(job: Job) {
  if (visitSaveStillWaiting(job)) {
    rememberVisitJob(job, { pending: true });
    return;
  }
  markVisitJobSynced(job);
  sendWaitingHours();
}

const visitJobSaveTail = new Map<string, Promise<void>>();

/** Run one save of this visit at a time, including a photo upload that is finishing. */
async function withVisitJobSave<T>(jobId: string, run: () => Promise<T>): Promise<T> {
  const previous = visitJobSaveTail.get(jobId) ?? Promise.resolve();
  let release = () => {};
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(
    () => current,
    () => current,
  );
  visitJobSaveTail.set(jobId, tail);
  await previous.catch(() => undefined);
  try {
    return await run();
  } finally {
    release();
    if (visitJobSaveTail.get(jobId) === tail) visitJobSaveTail.delete(jobId);
  }
}

function keepServerVisitPhotos(
  server: Job["beforePhotos"],
  next: Job["beforePhotos"],
): Job["beforePhotos"] {
  return mergeVisitPhotos(photosForServer(server), photosForServer(next));
}

/** Photo ids already stored on visits before the current one. */
function photoIdsOnEarlierVisits(visits: unknown, currentVisit: number): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(visits)) return ids;
  for (const visit of visits) {
    if (!visit || typeof visit !== "object") continue;
    const record = visit as {
      index?: unknown;
      beforePhotos?: Job["beforePhotos"];
      afterPhotos?: Job["afterPhotos"];
    };
    const index = typeof record.index === "number" ? record.index : 0;
    if (index >= currentVisit) continue;
    for (const photo of [...(record.beforePhotos || []), ...(record.afterPhotos || [])]) {
      if (photo?.id) ids.add(photo.id);
    }
  }
  return ids;
}

function currentVisitForPhotoSave(value: unknown, fallback: number | undefined): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 1) return value;
  return fallback && fallback >= 1 ? fallback : 1;
}

/**
 * After the server merge, drop photos that already belong to an earlier visit.
 * A return visit clears the job's current photos; the merge would put them back.
 */
function dropPhotosAlreadyOnEarlierVisits(
  photos: Job["beforePhotos"],
  visits: unknown,
  currentVisit: unknown,
): Job["beforePhotos"] {
  const earlier = photoIdsOnEarlierVisits(
    visits,
    currentVisitForPhotoSave(currentVisit, undefined),
  );
  if (!earlier.size) return photos;
  return (photos || []).filter((photo) => !earlier.has(photo.id));
}

function sendWaitingHours() {
  void import("@/lib/timesheets")
    .then(({ sendPendingTimesheetSaves }) => sendPendingTimesheetSaves())
    .catch(() => undefined);
}

function closeFinishedVisitHours() {
  if (!isFieldTech(state.membershipRole)) return;
  void import("@/lib/timesheets")
    .then(({ syncFinishedVisitDrafts }) => syncFinishedVisitDrafts())
    .catch(() => undefined);
}

const VISIT_PHOTO_UPLOAD_MS = 30_000;

function phonePhotoOnJob(photo: { path?: string; url?: string | null }) {
  return Boolean(photo.path?.startsWith("local:") || photo.url?.startsWith("blob:"));
}

function photosForServer(photos: Job["beforePhotos"]) {
  return (photos || []).filter((photo) => !phonePhotoOnJob(photo));
}

function keepPhoneVisitPhotos(screen: Job | undefined, shown: Job): Job {
  if (!screen) return shown;
  const local = (photos: Job["beforePhotos"]) =>
    (photos || []).filter((photo) => phonePhotoOnJob(photo));
  return {
    ...shown,
    beforePhotos: mergeVisitPhotos(shown.beforePhotos, local(screen.beforePhotos)),
    afterPhotos: mergeVisitPhotos(shown.afterPhotos, local(screen.afterPhotos)),
  };
}

function jobForServer(job: Job): Job {
  return {
    ...job,
    beforePhotos: photosForServer(job.beforePhotos),
    afterPhotos: photosForServer(job.afterPhotos),
    visits: (job.visits ?? []).map((visit) => ({
      ...visit,
      ...(visit.beforePhotos ? { beforePhotos: photosForServer(visit.beforePhotos) } : {}),
      ...(visit.afterPhotos ? { afterPhotos: photosForServer(visit.afterPhotos) } : {}),
    })),
  };
}

async function withVisitPhotoTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Photo upload timed out")), VISIT_PHOTO_UPLOAD_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function activateLocalPreview(error: string | null = null) {
  // Preserve in-memory mutations if the dispatcher already touched the board
  // before auth/org finished booting.
  const keep = Boolean(state.updatedAt);
  const demoRole = readDemoMembershipRole();
  const saved = keep ? null : readLocalPreviewSnapshot();

  setState({
    ready: true,
    loading: false,
    error,
    orgId: null,
    orgName: null,
    orgSlug: null,
    userId: null,
    userEmail: null,
    // Local preview defaults to owner; demo screenshots can flip via setDemoMembershipRole.
    membershipRole: demoRole ?? "owner",
    portalOnly: false,
    supportActive: false,
    customers: keep
      ? state.customers
      : saved?.customers?.length
        ? saved.customers
        : DEFAULT_CUSTOMERS,
    members: keep ? state.members : DEFAULT_MEMBERS,
    crews: keep ? state.crews : DEFAULT_CREWS,
    jobs: keep ? state.jobs : saved?.jobs?.length ? saved.jobs : DEFAULT_JOBS,
    quotes: keep
      ? state.quotes
      : saved?.quotes?.length
        ? saved.quotes
        : DEFAULT_QUOTES,
    invoices: keep
      ? state.invoices
      : saved?.invoices?.length
        ? saved.invoices
        : DEFAULT_INVOICES,
    payments: keep ? state.payments : DEFAULT_PAYMENTS,
    assessments: keep ? state.assessments : DEFAULT_ASSESSMENTS,
    requests: keep ? state.requests : DEFAULT_REQUESTS,
    settings: keep
      ? state.settings
      : saved?.settings
        ? saved.settings
        : DEFAULT_SETTINGS,
  });
  setState({
    customers: markCustomersActiveFromJobs(state.customers, state.jobs),
  });
  if (isFieldTech(state.membershipRole)) {
    bindVisitOfflineScope({
      orgId: "local",
      userId: "preview",
      cacheJobs: true,
    });
    setState({ jobs: overlayVisitOfflineJobs(state.jobs) });
    cacheTechVisitJobs(state.jobs);
  }
  startVisitOfflineSync();
  void restoreVisitPhotosIntoState();
  emitWorkspaceReady();
  sendWaitingHours();
}

function bootVisitOfflineCache() {
  dropStaleVisitJobs(todayIsoDate());
  const snapshot = readVisitOfflineWorkspace();
  const cached = listCachedVisitJobs();
  if (!snapshot) return false;
  setState({
    ready: true,
    loading: false,
    error: null,
    orgId: snapshot.orgId,
    orgName: snapshot.orgName,
    orgSlug: snapshot.orgSlug,
    userId: snapshot.userId,
    userEmail: snapshot.userEmail,
    membershipRole: snapshot.membershipRole,
    portalOnly: false,
    supportActive: false,
    customers: markCustomersActiveFromJobs(
      snapshot.customers,
      overlayVisitOfflineJobs(cached),
    ),
    members: snapshot.members,
    crews: snapshot.crews,
    jobs: overlayVisitOfflineJobs(cached),
    settings: snapshot.settings,
  });
  visitOfflineBootedFromCache = true;
  startVisitOfflineSync();
  startVisitOfflineReconnectPoll();
  void restoreVisitPhotosIntoState();
  emitWorkspaceReady();
  sendWaitingHours();
  return true;
}

async function sessionUserId(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data } = await client().auth.getSession();
    return data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

export async function ensureWorkspace(
  options: EnsureWorkspaceOptions = {},
): Promise<WorkspaceState> {
  const cachedScope = readVisitOfflineScope();
  if (cachedScope) {
    const userId = (await sessionUserId()) ?? cachedScope.userId;
    if (userId === cachedScope.userId) {
      bindVisitOfflineScope(cachedScope);
    }
  }
  if (
    browserIsOffline() &&
    hasVisitOfflineCache() &&
    bootVisitOfflineCache()
  ) {
    return state;
  }

  if (!isSupabaseConfigured()) {
    activateLocalPreview("Supabase env vars are missing");
    return state;
  }

  if (options.force) {
    if (realtimeChannel) {
      void client().removeChannel(realtimeChannel);
      realtimeChannel = null;
    }
    state = { ...EMPTY, loading: true };
    bootPromise = null;
    resetDashboardInsightsLoad();
  } else if (options.preferOrgId && options.preferOrgId !== state.orgId) {
    resetDashboardInsightsLoad();
  }

  if (
    state.ready &&
    state.orgId &&
    !visitOfflineNeedsReload &&
    !options.requireJoin &&
    !options.preferJoinSlug &&
    !options.preferInviteToken &&
    !options.force &&
    !options.preferOrgId
  ) {
    return state;
  }
  if (bootPromise) {
    await bootPromise;
    return state;
  }

  bootPromise = (async () => {
    setState({ loading: true, error: null });
    try {
      const sb = client();
      // Client boot: read the cached session (local; refreshes only when
      // expired). getUser() always hits Auth over the network and was the
      // main intermittent cold-deep-link stall (often multi-second).
      const { data: sessionData, error: sessionError } =
        await sb.auth.getSession();
      if (sessionError) throw sessionError;
      const user = sessionData.session?.user ?? null;
      if (!user) {
        // Signed-out but env present: still allow a mutable day board locally.
        activateLocalPreview(null);
        return;
      }

      const pendingMeta = readSignupMeta();
      if (
        pendingMeta &&
        (pendingMeta.full_name || pendingMeta.business_name)
      ) {
        const { data: updated, error: metaError } = await sb.auth.updateUser({
          data: {
            ...(pendingMeta.full_name
              ? { full_name: pendingMeta.full_name }
              : {}),
            ...(pendingMeta.business_name
              ? { business_name: pendingMeta.business_name }
              : {}),
          },
        });
        if (!metaError && updated.user) {
          Object.assign(user, updated.user);
        }
      }

      const metaJoin =
        typeof user.user_metadata?.join_slug === "string"
          ? user.user_metadata.join_slug.trim().toLowerCase()
          : null;
      const metaInvite =
        typeof user.user_metadata?.invite_token === "string"
          ? user.user_metadata.invite_token.trim()
          : null;
      const storedJoin =
        typeof window !== "undefined"
          ? window.localStorage.getItem(JOIN_SLUG_KEY)
          : null;
      const explicitInvite = options.preferInviteToken?.trim() || null;
      let inviteToken =
        explicitInvite ||
        readInviteToken() ||
        metaInvite;
      const joinSlug =
        (options.preferJoinSlug?.trim().toLowerCase() || null) ||
        storedJoin ||
        metaJoin;
      const metaJoinRole = parseJoinMembershipRole(
        user.user_metadata?.join_role ?? pendingMeta?.join_role,
      );
      const joinRole: JoinMembershipRole =
        options.preferJoinRole ||
        (typeof window !== "undefined" ? readJoinRole() : null) ||
        metaJoinRole;
      let requireJoin =
        Boolean(options.requireJoin) ||
        Boolean(pendingMeta?.require_join) ||
        Boolean(inviteToken);

      let organizationId: string | null = null;
      let supportActive = false;
      lastInviteAcceptError = null;

      // Common cold path: support RPC + first membership in parallel.
      // Invite/join still win after support when present. Membership is
      // also loaded before a leftover invite so a used token cannot
      // block an existing member on the next full load.
      const needsJoinOrInvite = Boolean(inviteToken || joinSlug);
      const supportPromise = sb.rpc("god_active_support_session");
      const membershipPromise =
        (!needsJoinOrInvite || Boolean(inviteToken)) && !options.preferOrgId
          ? sb
              .from("organization_members")
              .select("organization_id")
              .eq("user_id", user.id)
              .order("created_at", { ascending: true })
              .limit(1)
              .maybeSingle()
          : null;

      const { data: supportRows } = await supportPromise;
      const supportRow = Array.isArray(supportRows)
        ? supportRows[0]
        : supportRows;
      if (supportRow?.organization_id) {
        organizationId = String(supportRow.organization_id);
        supportActive = true;
      } else if (options.preferOrgId) {
        // Hint from redirect (?support=) before RPC settles — still need session.
        organizationId = options.preferOrgId;
      }

      let existingMembershipOrgId: string | null = null;
      let membershipLoaded = false;
      if (inviteToken) {
        if (membershipPromise) {
          const { data: existingMembership } = await membershipPromise;
          existingMembershipOrgId = existingMembership?.organization_id
            ? String(existingMembership.organization_id)
            : null;
        } else {
          existingMembershipOrgId = await readExistingMembershipOrgId(
            sb,
            user.id,
          );
        }
        membershipLoaded = true;
      }

      // Leftover metadata/localStorage tokens are ignored once the user
      // already belongs to a workspace. An explicit invite URL still tries
      // to accept, then falls back to that membership if accept fails.
      if (
        !organizationId &&
        inviteToken &&
        existingMembershipOrgId &&
        !explicitInvite
      ) {
        inviteToken = null;
        requireJoin =
          Boolean(options.requireJoin) || Boolean(pendingMeta?.require_join);
        clearStoredInviteToken();
        clearJoinRole();
        await saveInviteTokenToUserMetadata(sb, user, null);
        organizationId = existingMembershipOrgId;
      }

      if (!organizationId && inviteToken) {
        const accepted = await joinWorkspaceOnServer({ inviteToken });
        if (accepted.error) {
          const memberOrgId =
            existingMembershipOrgId ||
            (await readExistingMembershipOrgId(sb, user.id));
          if (memberOrgId) {
            clearStoredInviteToken();
            await saveInviteTokenToUserMetadata(sb, user, null);
            lastInviteAcceptError = accepted.error;
            organizationId = memberOrgId;
            inviteToken = null;
            requireJoin = false;
          } else {
            // Keep the invite. Without it, the next load would create a
            // workspace and make the invited person its owner.
            // Saved on the account too, for sign-out and other devices.
            stashInviteToken(inviteToken);
            await saveInviteTokenToUserMetadata(sb, user, inviteToken);
            throw new Error(accepted.error);
          }
        } else if (accepted.organizationId) {
          organizationId = accepted.organizationId;
          clearStoredInviteToken();
          clearJoinRole();
          if (typeof window !== "undefined") {
            window.localStorage.removeItem(JOIN_SLUG_KEY);
            window.localStorage.removeItem(JOIN_ROLE_KEY);
          }
          clearSignupMeta();
          await saveInviteTokenToUserMetadata(sb, user, null);
        }
      } else if (!organizationId && joinSlug) {
        const joined = await joinWorkspaceOnServer({
          joinSlug,
          joinRole,
        });
        if (joined.error) {
          if (requireJoin || storedJoin || metaJoin) {
            throw new Error(joined.error);
          }
        } else if (joined.organizationId) {
          organizationId = joined.organizationId;
          clearJoinRole();
          if (typeof window !== "undefined") {
            window.localStorage.removeItem(JOIN_SLUG_KEY);
            window.localStorage.removeItem(JOIN_ROLE_KEY);
          }
          clearSignupMeta();
        } else if (requireJoin) {
          throw new Error("Workspace not found");
        }
      }
      if (!organizationId) {
        if (membershipLoaded) {
          organizationId = existingMembershipOrgId;
        } else {
          const { data: existingMembership } = membershipPromise
            ? await membershipPromise
            : await sb
                .from("organization_members")
                .select("organization_id")
                .eq("user_id", user.id)
                .order("created_at", { ascending: true })
                .limit(1)
                .maybeSingle();
          if (existingMembership?.organization_id) {
            organizationId = String(existingMembership.organization_id);
          }
        }
      }

      if (!organizationId) {
        const { data: portalLinks } = await sb.rpc("get_my_portal_links");
        const links = Array.isArray(portalLinks) ? portalLinks : [];
        const link = links[0] as
          | {
              organization_id?: string;
              customer_id?: string;
              org_name?: string;
              org_slug?: string;
            }
          | undefined;
        if (link?.organization_id && link.customer_id) {
          const organizationIdPortal = String(link.organization_id);
          const domain = await loadDomain(organizationIdPortal, emptyDomainScope());
          if (typeof window !== "undefined") {
            window.localStorage.setItem(
              "proflow.portal.customerId",
              String(link.customer_id),
            );
          }
          setState({
            ready: true,
            loading: false,
            error: null,
            orgId: organizationIdPortal,
            orgName: domain.orgName || link.org_name || null,
            orgSlug: domain.orgSlug || link.org_slug || null,
            userId: user.id,
            userEmail: user.email ?? null,
            membershipRole: null,
            portalOnly: true,
            supportActive: false,
            customers: [],
            members: [],
            crews: [],
            jobs: [],
            quotes: [],
            invoices: [],
            creditMemos: [],
            quickBooksConnected: false,
            payments: [],
            assessments: [],
            requests: [],
        settings: domain.settings,
      });
      attachRealtime(organizationIdPortal);
          emitWorkspaceReady();
          return;
        }
      }

      let justBootstrapped = false;
      if (!organizationId) {
        if (requireJoin && (joinSlug || inviteToken)) {
          throw new Error("Workspace not found");
        }
        const accessResponse = await fetch("/api/team/access-status");
        const accessBody = (await accessResponse.json().catch(() => ({}))) as {
          deactivated?: boolean;
          message?: string | null;
          error?: string | null;
        };
        if (!accessResponse.ok) {
          throw new Error(accessBody.error || "Could not check shop access.");
        }
        if (accessBody.deactivated) {
          throw new Error(
            accessBody.message ||
              "Your access to this shop is turned off. Ask the owner.",
          );
        }
        const { data: orgId, error: bootError } = await sb.rpc(
          "bootstrap_organization",
          {
            org_name:
              pendingMeta?.business_name ||
              user.user_metadata?.business_name ||
              pendingMeta?.full_name ||
              user.user_metadata?.full_name ||
              "Jobsflow workspace",
          },
        );
        if (bootError) throw bootError;
        organizationId = String(orgId);
        justBootstrapped = true;
        clearSignupMeta();
      }

      // Domain + membership role in parallel (role does not depend on seed).
      const membershipRolePromise = supportActive
        ? Promise.resolve("admin" as MembershipRole)
        : loadMembershipRole(organizationId, user.id);

      let domain = await loadDomain(organizationId, emptyDomainScope());
      const membershipRole = await membershipRolePromise;
      const empty =
        !domain.seededAt &&
        !isFieldTech(membershipRole) &&
        (await orgHasNoShopRows(organizationId));

      if (empty && !domain.seededAt) {
        // Full Edwards HVAC demo world only for named demo org slugs.
        // Other tenants get empty Postgres truth — no fixed cus-chen PKs.
        if (isDemoSeedOrgSlug(domain.orgSlug)) {
          const seed = gatherSeedOrMigrate();
          await persistSeed(organizationId, seed, membershipRole);
        } else {
          await markSeededEmpty(organizationId);
        }
        domain = await loadDomain(organizationId, emptyDomainScope());
      }

      // Jobber-style first-run: only brand-new owner orgs (not join/invite).
      if (
        justBootstrapped &&
        !isDemoSeedOrgSlug(domain.orgSlug) &&
        empty
      ) {
        const initial = blankWorkspaceSettings({
          businessName:
            domain.orgName ||
            pendingMeta?.business_name ||
            user.user_metadata?.business_name ||
            "Jobsflow workspace",
          ownerName:
            pendingMeta?.full_name ||
            (typeof user.user_metadata?.full_name === "string"
              ? user.user_metadata.full_name
              : "") ||
            "",
          ownerEmail: user.email ?? "",
          onboardingComplete: false,
        });
        const { error: settingsError } = await sb
          .from("organizations")
          .update({
            settings: initial,
            name: initial.businessName,
          })
          .eq("id", organizationId);
        if (!settingsError) {
          const { data: orgAfter } = await sb
            .from("organizations")
            .select("version")
            .eq("id", organizationId)
            .maybeSingle();
          domain = {
            ...domain,
            settings: {
              ...initial,
              version:
                typeof orgAfter?.version === "number" ? orgAfter.version : 2,
            },
            orgName: initial.businessName,
          };
        }
      }

      bindVisitOfflineScope({
        orgId: organizationId,
        userId: user.id,
        cacheJobs: isFieldTech(membershipRole),
      });

      setState({
        ready: true,
        loading: false,
        error: null,
        orgId: organizationId,
        orgName: domain.orgName || (supportRow?.org_name ? String(supportRow.org_name) : null),
        orgSlug: domain.orgSlug || (supportRow?.org_slug ? String(supportRow.org_slug) : null),
        userId: user.id,
        userEmail: user.email ?? null,
        membershipRole,
        portalOnly: false,
        supportActive,
        customers: [],
        members: [],
        crews: [],
        jobs: overlayVisitOfflineJobs([]),
        quotes: [],
        invoices: [],
        creditMemos: [],
        quickBooksConnected: false,
        payments: [],
        assessments: [],
        requests: [],
        settings: domain.settings,
      });
      rememberSettingsCopy(domain.settings);
      attachRealtime(organizationId);
      cacheTechVisitJobs(state.jobs);
      rememberTechWorkspace();
      visitOfflineNeedsReload = false;
      visitOfflineBootedFromCache = false;
      void restoreVisitPhotosIntoState();
      startVisitOfflineSync();
      void flushVisitOfflineQueue();
      emitWorkspaceReady();
      sendWaitingHours();
    } catch (error) {
      if (hasVisitOfflineCache() && bootVisitOfflineCache()) {
        return;
      }
      const message =
        error instanceof Error ? error.message : "Failed to load workspace";
      setState({ ready: false, loading: false, error: message });
    } finally {
      bootPromise = null;
    }
  })();

  await bootPromise;
  return state;
}

/** Keep a row this tab changed after the load started, including a new row. */
function mergeLoadedRows<T extends { id: string }>(
  collection: (typeof LOCAL_ROW_COLLECTIONS)[number],
  current: T[],
  incoming: T[],
  replace: boolean,
  loadClock: number,
  scope?: DomainLoadScope,
): T[] {
  const touchedAfter = (id: string) =>
    (localRowTouched.get(rowKey(collection, id)) ?? 0) > loadClock;
  const removedAfter = (id: string) =>
    (localRowRemoved.get(rowKey(collection, id)) ?? 0) > loadClock;
  const held = (id: string) =>
    touchedAfter(id) ||
    rowSavePending(collection, id) ||
    (collection === "invoices" && invoiceSaveChains.has(id)) ||
    (collection === "customers" && pendingCustomerBalances.has(id));
  const currentById = new Map(current.map((row) => [row.id, row]));
  const keptLocal = (local: T, incomingRow: T): T => {
    if (collection === "customers" && scope) {
      return mergeTouchedCustomer(
        local as unknown as Customer,
        incomingRow as unknown as Customer,
        scope,
      ) as unknown as T;
    }
    return local;
  };
  const keptIncoming = incoming
    .filter((row) => !removedAfter(row.id))
    .filter((row) => !(held(row.id) && !currentById.has(row.id)))
    .map((row) => {
      if (!held(row.id)) return row;
      const local = currentById.get(row.id);
      return local ? keptLocal(local, row) : row;
    });

  if (!replace) {
    const next = new Map(currentById);
    for (const row of keptIncoming) {
      if (removedAfter(row.id)) {
        next.delete(row.id);
        continue;
      }
      if (held(row.id) && currentById.has(row.id)) {
        next.set(row.id, keptLocal(currentById.get(row.id)!, row));
        continue;
      }
      if (held(row.id) && !currentById.has(row.id)) {
        next.delete(row.id);
        continue;
      }
      next.set(row.id, row);
    }
    for (const row of current) {
      if (removedAfter(row.id)) next.delete(row.id);
    }
    return [...next.values()];
  }

  const incomingIds = new Set(keptIncoming.map((row) => row.id));
  const localOnly = current.filter(
    (row) =>
      held(row.id) &&
      !incomingIds.has(row.id) &&
      !removedAfter(row.id),
  );
  return [...localOnly, ...keptIncoming];
}

const STORE_LOAD_WRITE_WAIT_MS = 300;

type PendingRowWrite = {
  rows: Array<{ collection: (typeof LOCAL_ROW_COLLECTIONS)[number]; id: string }>;
  done: Promise<void>;
};

const pendingRowWrites: PendingRowWrite[] = [];

function rowSavePending(
  collection: (typeof LOCAL_ROW_COLLECTIONS)[number],
  id: string,
) {
  return pendingRowWrites.some((write) =>
    write.rows.some((row) => row.collection === collection && row.id === id),
  );
}

function scopeLoadsId(
  scope: IdScope | JobScope | InvoiceScope,
  id: string,
  customerId?: string | null,
): boolean {
  if (scope.kind === "none") return false;
  if (scope.kind === "all" || scope.kind === "drafts") return true;
  if (scope.kind === "id") return scope.id === id;
  if (scope.kind === "ids") return scope.ids.includes(id);
  if (scope.kind === "customer") return !customerId || scope.customerId === customerId;
  return true;
}

function writeAffectsScope(write: PendingRowWrite, scope: DomainLoadScope): boolean {
  return write.rows.some((row) => {
    if (row.collection === "customers") {
      return scopeLoadsId(scope.customers, row.id);
    }
    if (row.collection === "jobs") return scope.jobs.kind !== "none";
    if (row.collection === "quotes") return scope.quotes.kind !== "none";
    if (row.collection === "invoices") return scope.invoices.kind !== "none";
    if (row.collection === "assessments") return scope.assessments.kind !== "none";
    if (row.collection === "requests") return scope.requests.kind !== "none";
    if (row.collection === "members") return scope.members;
    if (row.collection === "crews") return scope.crews;
    if (row.collection === "payments") return scope.payments;
    if (row.collection === "creditMemos") return scope.creditMemos;
    return false;
  });
}

/**
 * Wait briefly for saves that touch rows this screen loads.
 * A stuck save must not hold the screen, and the local row stays until it lands.
 */
async function beginStoreLoad(scope?: DomainLoadScope): Promise<number> {
  const waits = pendingRowWrites
    .filter((write) => !scope || writeAffectsScope(write, scope))
    .map((write) => write.done);
  if (scope && scope.invoices.kind !== "none") {
    waits.push(...invoiceSaveChains.values());
  }
  if (!scope) {
    waits.push(...pendingSideWrites, ...invoiceSaveChains.values());
  } else if (scope.customers.kind !== "none") {
    waits.push(...pendingSideWrites);
  }
  if (waits.length) {
    await Promise.race([
      Promise.all(waits),
      new Promise<void>((resolve) => {
        setTimeout(resolve, STORE_LOAD_WRITE_WAIT_MS);
      }),
    ]);
  }
  return localRowClock;
}

function customerChildLoaded(
  customer: Customer,
  child: "sites" | "notes" | "agreements",
): boolean {
  if (child === "sites") {
    return customer.sitesLoaded === true || (customer.sitesLoaded !== false && customer.sites.length > 0);
  }
  if (child === "notes") {
    return customer.notesLoaded === true || (customer.notesLoaded !== false && customer.notes.length > 0);
  }
  const agreements = customer.agreements ?? [];
  return (
    customer.agreementsLoaded === true ||
    (customer.agreementsLoaded !== false && agreements.length > 0)
  );
}

function mergeTouchedCustomer(
  local: Customer,
  incoming: Customer,
  scope: DomainLoadScope,
): Customer {
  return {
    ...local,
    sites: customerChildLoaded(local, "sites")
      ? local.sites
      : scope.sites
        ? incoming.sites
        : local.sites,
    notes: customerChildLoaded(local, "notes")
      ? local.notes
      : scope.notes
        ? incoming.notes
        : local.notes,
    agreements: customerChildLoaded(local, "agreements")
      ? local.agreements
      : scope.agreements
        ? incoming.agreements
        : local.agreements,
    sitesLoaded: customerChildLoaded(local, "sites") || scope.sites,
    notesLoaded: customerChildLoaded(local, "notes") || scope.notes,
    agreementsLoaded: customerChildLoaded(local, "agreements") || scope.agreements,
  };
}

/** Customer the office portal is showing, matching the picker default. */
function staffShownPortalCustomerId(search: string): string | null {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const prefer = params.get("as");
  const active = state.customers.filter((customer) => !customer.archived);
  if (prefer) {
    const match = active.find((customer) => customer.id === prefer);
    if (match) return match.id;
  }
  if (state.userId) {
    const linked = active.find((customer) => customer.authUserId === state.userId);
    if (linked) return linked.id;
  }
  const stored =
    typeof window !== "undefined"
      ? window.localStorage.getItem("proflow.portal.customerId")
      : null;
  if (stored) {
    const match = active.find((customer) => customer.id === stored);
    if (match) return match.id;
  }
  if (isOfficeOrAbove(state.membershipRole)) {
    return (
      active.find((customer) => customer.id === "cus-chen")?.id ??
      active[0]?.id ??
      null
    );
  }
  return null;
}

function relatedCustomerIds(domain: {
  jobs: Job[];
  quotes: Quote[];
  invoices: Invoice[];
  assessments: Assessment[];
}): string[] {
  const ids = new Set<string>();
  for (const job of domain.jobs) if (job.customerId) ids.add(job.customerId);
  for (const quote of domain.quotes) if (quote.customerId) ids.add(quote.customerId);
  for (const invoice of domain.invoices) {
    if (invoice.customerId) ids.add(invoice.customerId);
  }
  for (const assessment of domain.assessments) {
    if (assessment.customerId) ids.add(assessment.customerId);
  }
  return [...ids];
}

function preserveUnloadedCustomerChildren(
  previous: Customer[],
  incoming: Customer[],
  scope: DomainLoadScope,
): Customer[] {
  const prior = new Map(previous.map((customer) => [customer.id, customer]));
  return incoming.map((customer) => {
    const before = prior.get(customer.id);
    if (!before) return customer;
    return {
      ...customer,
      sites: scope.sites ? customer.sites : before.sites,
      notes: scope.notes ? customer.notes : before.notes,
      agreements: scope.agreements ? customer.agreements : before.agreements,
      sitesLoaded: scope.sites || Boolean(before.sitesLoaded),
      notesLoaded: scope.notes || Boolean(before.notesLoaded),
      agreementsLoaded: scope.agreements || Boolean(before.agreementsLoaded),
    };
  });
}

function applyLoadedDomain(
  domain: Awaited<ReturnType<typeof loadDomain>>,
  plan: ScreenLoadPlan,
  scope: DomainLoadScope = plan.scope,
  loadClock = localRowClock,
) {
  const replace = plan.replace;
  const incomingCustomers = preserveUnloadedCustomerChildren(
    state.customers,
    domain.customers,
    scope,
  );
  applyingLoadedRows = true;
  try {
    const nextJobs =
      domain.jobs.length || replace.jobs
        ? overlayVisitOfflineJobs(
            mergeLoadedRows(
              "jobs",
              state.jobs,
              domain.jobs.map((job) => {
                const before = state.jobs.find((item) => item.id === job.id);
                return before
                  ? {
                      ...job,
                      visits: keepSavedVisitStretches(before.visits, job.visits),
                    }
                  : job;
              }),
              Boolean(replace.jobs),
              loadClock,
            ),
          )
        : state.jobs;
    const nextCustomers =
      incomingCustomers.length || replace.customers
        ? mergeLoadedRows(
            "customers",
            state.customers,
            incomingCustomers,
            Boolean(replace.customers),
            loadClock,
            scope,
          )
        : state.customers;
    rememberLoadedSaveCopies(domain);
    setState({
      customers: markCustomersActiveFromJobs(nextCustomers, nextJobs),
      members: domain.members.length || replace.members
        ? hidePayRowsForTechnician(
            mergeLoadedRows(
              "members",
              state.members,
              domain.members,
              Boolean(replace.members),
              loadClock,
            ),
            state.membershipRole,
          )
        : state.members,
      crews: domain.crews.length || replace.crews
        ? mergeLoadedRows(
            "crews",
            state.crews,
            domain.crews,
            Boolean(replace.crews),
            loadClock,
          )
        : state.crews,
      jobs: nextJobs,
      quotes: domain.quotes.length || replace.quotes
        ? mergeLoadedRows(
            "quotes",
            state.quotes,
            domain.quotes,
            Boolean(replace.quotes),
            loadClock,
          )
        : state.quotes,
      invoices: domain.invoices.length || replace.invoices
        ? mergeLoadedRows(
            "invoices",
            state.invoices,
            domain.invoices,
            Boolean(replace.invoices),
            loadClock,
          )
        : state.invoices,
      creditMemos: domain.creditMemos.length || replace.creditMemos
        ? mergeLoadedRows(
            "creditMemos",
            state.creditMemos,
            domain.creditMemos,
            Boolean(replace.creditMemos),
            loadClock,
          )
        : state.creditMemos,
      payments: domain.payments.length || replace.payments
        ? mergeLoadedRows(
            "payments",
            state.payments.map((payment) => ({ ...payment, id: payment.id })),
            domain.payments,
            Boolean(replace.payments),
            loadClock,
          )
        : state.payments,
      assessments: domain.assessments.length || replace.assessments
        ? mergeLoadedRows(
            "assessments",
            state.assessments,
            domain.assessments,
            Boolean(replace.assessments),
            loadClock,
          )
        : state.assessments,
      requests: domain.requests.length || replace.requests
        ? mergeLoadedRows(
            "requests",
            state.requests,
            domain.requests,
            Boolean(replace.requests),
            loadClock,
          )
        : state.requests,
      quickBooksConnected: domain.quickBooksConnected || state.quickBooksConnected,
      settings: domain.settings ?? state.settings,
      orgName: domain.orgName || state.orgName,
      orgSlug: domain.orgSlug || state.orgSlug,
    });
  } finally {
    applyingLoadedRows = false;
  }
}

/**
 * Load the rows the current screen shows. Sign-in itself does not call this.
 * Local preview already holds the demo snapshot.
 */
export async function loadScreenData(
  pathname: string,
  search = "",
): Promise<void> {
  const previousScreenKey = screenLoadKey;
  await ensureWorkspace();
  if (!state.ready) return;
  if (!state.orgId) {
    screenLoadKey = `${pathname}?${search}`;
    screenLoadStatus = "ready";
    screenLoadError = null;
    refreshScreenLoadSnapshot();
    emitWorkspaceChange();
    const localJobId = new URLSearchParams(
      search.startsWith("?") ? search.slice(1) : search,
    ).get("job");
    if (
      localJobId &&
      (pathname === "/jobs" || pathname === "/schedule")
    ) {
      await loadPaneAvailabilityJobs(localJobId);
    }
    return;
  }

  const portalCustomerId =
    typeof window !== "undefined"
      ? window.localStorage.getItem("proflow.portal.customerId")
      : null;
  const plan = screenLoadPlan(pathname, search, {
    portalOnly: state.portalOnly,
    portalCustomerId,
  });
  if (!plan) {
    screenLoadKey = `${pathname}?${search}`;
    screenLoadStatus = "ready";
    screenLoadError = null;
    refreshScreenLoadSnapshot();
    emitWorkspaceChange();
    return;
  }

  const token = ++screenLoadToken;
  screenLoadKey = plan.key;
  screenLoadStatus = "loading";
  screenLoadError = null;
  refreshScreenLoadSnapshot();
  const openingJobId =
    pathname === "/jobs" || pathname === "/schedule"
      ? new URLSearchParams(
          search.startsWith("?") ? search.slice(1) : search,
        ).get("job")
      : null;
  if (openingJobId) {
    paneAvailabilitySnapshot = {
      key: openingJobId,
      status: "loading",
      error: null,
    };
  }
  emitWorkspaceChange();

  if (screenUsesVisitCache() && restoreCachedVisitRows()) {
    screenLoadStatus = "ready";
    screenLoadError = null;
    refreshScreenLoadSnapshot();
    emitWorkspaceChange();
    return;
  }

  try {
    const loadClock = await beginStoreLoad(plan.scope);
    if (token !== screenLoadToken) return;
    if (isFieldTech(state.membershipRole) && !state.members.length) {
      const rosterScope: DomainLoadScope = {
        ...emptyDomainScope(),
        members: true,
        crews: true,
      };
      const roster = await loadDomain(state.orgId, rosterScope);
      if (token !== screenLoadToken) return;
      applyLoadedDomain(roster, { ...plan, replace: {} }, rosterScope, loadClock);
    }
    const domain = await loadDomain(state.orgId, plan.scope);
    if (token !== screenLoadToken) return;
    applyLoadedDomain(domain, plan, plan.scope, loadClock);

    let shownPortalCustomerId =
      pathname.startsWith("/portal") && plan.scope.jobs.kind === "customer"
        ? plan.scope.jobs.customerId
        : pathname.startsWith("/portal") && plan.scope.customers.kind === "id"
          ? plan.scope.customers.id
          : null;
    if (pathname.startsWith("/portal") && !state.portalOnly && !shownPortalCustomerId) {
      shownPortalCustomerId = staffShownPortalCustomerId(search);
      if (shownPortalCustomerId) {
        const rowScope = {
          ...portalCustomerScope(shownPortalCustomerId, pathname),
          customers: { kind: "none" as const },
        };
        const rows = await loadDomain(state.orgId, rowScope);
        if (token !== screenLoadToken) return;
        applyLoadedDomain(rows, { ...plan, replace: {} }, rowScope, loadClock);
      }
    }

    const portalCustomerLimit =
      pathname.startsWith("/portal") ? shownPortalCustomerId : null;
    const missingCustomerIds = relatedCustomerIds(domain).filter(
      (id) =>
        !state.customers.some((customer) => customer.id === id) &&
        (!portalCustomerLimit || id === portalCustomerLimit),
    );
    if (plan.scope.customers.kind !== "all" && missingCustomerIds.length) {
      const relatedScope: DomainLoadScope = {
        ...emptyDomainScope(),
        customers: { kind: "ids", ids: missingCustomerIds },
        sites: true,
        notes: true,
        agreements: pathname.startsWith("/customers/"),
      };
      const related = await loadDomain(state.orgId, relatedScope);
      if (token !== screenLoadToken) return;
      applyLoadedDomain(related, { ...plan, replace: {} }, relatedScope, loadClock);
    }
    // The parent account that pays sets the due date on new invoices.
    const shownCustomerIds = new Set(relatedCustomerIds(domain));
    const missingPayerIds = pathname.startsWith("/portal")
      ? []
      : state.customers.flatMap((customer) =>
          shownCustomerIds.has(customer.id) &&
          customer.billToParent &&
          customer.parentCustomerId &&
          !state.customers.some((item) => item.id === customer.parentCustomerId)
            ? [customer.parentCustomerId]
            : [],
        );
    if (plan.scope.customers.kind !== "all" && missingPayerIds.length) {
      const payerScope: DomainLoadScope = {
        ...emptyDomainScope(),
        customers: { kind: "ids", ids: [...new Set(missingPayerIds)] },
        sites: true,
      };
      const payers = await loadDomain(state.orgId, payerScope);
      if (token !== screenLoadToken) return;
      applyLoadedDomain(payers, { ...plan, replace: {} }, payerScope, loadClock);
    }

    const portalCustomerIdForDetail = shownPortalCustomerId;
    if (
      portalCustomerIdForDetail &&
      pathname.startsWith("/portal/invoices/") &&
      pathname !== "/portal/invoices"
    ) {
      const invoice =
        domain.invoices[0] ??
        state.invoices.find((item) => item.id === decodeURIComponent(pathname.slice("/portal/invoices/".length)));
      if (invoice?.jobId) {
        const jobScope: DomainLoadScope = {
          ...emptyDomainScope(),
          jobs: { kind: "id", id: invoice.jobId },
        };
        const jobDomain = await loadDomain(state.orgId, jobScope);
        if (token !== screenLoadToken) return;
        const linked = jobDomain.jobs.filter(
          (job) => job.customerId === portalCustomerIdForDetail,
        );
        applyLoadedDomain(
          { ...jobDomain, jobs: linked },
          { ...plan, replace: {} },
          jobScope,
          loadClock,
        );
        if (linked.length) {
          const quoteScope: DomainLoadScope = {
            ...emptyDomainScope(),
            quotes: { kind: "customer", customerId: portalCustomerIdForDetail },
          };
          const quotes = await loadDomain(state.orgId, quoteScope);
          if (token !== screenLoadToken) return;
          applyLoadedDomain(quotes, { ...plan, replace: {} }, quoteScope, loadClock);
        }
      }
    }

    if (
      portalCustomerIdForDetail &&
      pathname.startsWith("/portal/quotes/") &&
      pathname !== "/portal/quotes" &&
      domain.quotes[0]?.jobId
    ) {
      const jobScope: DomainLoadScope = {
        ...emptyDomainScope(),
        jobs: { kind: "id", id: domain.quotes[0].jobId },
      };
      const jobDomain = await loadDomain(state.orgId, jobScope);
      if (token !== screenLoadToken) return;
      applyLoadedDomain(
        {
          ...jobDomain,
          jobs: jobDomain.jobs.filter(
            (job) => job.customerId === portalCustomerIdForDetail,
          ),
        },
        { ...plan, replace: {} },
        jobScope,
        loadClock,
      );
    }

    const scheduleParams = new URLSearchParams(
      search.startsWith("?") ? search.slice(1) : search,
    );
    const scheduleJobId =
      pathname === "/jobs" || pathname === "/schedule"
        ? scheduleParams.get("job")
        : null;
    if (scheduleJobId) {
      await loadPaneAvailabilityJobs(scheduleJobId);
      if (token !== screenLoadToken) return;
    } else {
      setPaneAvailability(null, "idle", null);
    }
    const quoteJob =
      plan.scope.jobs.kind === "id"
        ? domain.jobs[0]
        : scheduleJobId
          ? domain.jobs.find((job) => job.id === scheduleJobId) ||
            state.jobs.find((job) => job.id === scheduleJobId) ||
            null
          : null;
    if (quoteJob) {
      const job = quoteJob;
      const quoteIds = job.partsQuoteId ? [job.partsQuoteId] : [];
      const quoteRes = await client()
        .from(readTable("quotes", state.membershipRole))
        .select("*")
        .eq("organization_id", state.orgId)
        .or(`job_id.eq.${job.id},converted_job_id.eq.${job.id}`);
      if (quoteRes.error) throw quoteRes.error;
      const quoteRows = [...asRows(quoteRes.data)];
      if (quoteIds.length) {
        const extraScope: DomainLoadScope = {
          ...emptyDomainScope(),
          quotes: { kind: "ids", ids: quoteIds },
        };
        const extra = await loadDomain(state.orgId, extraScope);
        applyLoadedDomain(extra, { ...plan, replace: {} }, extraScope, loadClock);
      }
      if (quoteRows.length) {
        const mappedScope: DomainLoadScope = {
          ...emptyDomainScope(),
          quotes: {
            kind: "ids",
            ids: quoteRows.map((row) => String(row.id)),
          },
        };
        const mapped = await loadDomain(state.orgId, mappedScope);
        if (token !== screenLoadToken) return;
        applyLoadedDomain(mapped, { ...plan, replace: {} }, mappedScope, loadClock);
      }
      const requestRes = await client()
        .from("parts_requests")
        .select("quote_id")
        .eq("organization_id", state.orgId)
        .eq("job_id", job.id);
      if (requestRes.error) throw requestRes.error;
      const requestQuoteIds = asRows(requestRes.data)
        .map((row) => (typeof row.quote_id === "string" ? row.quote_id : ""))
        .filter(Boolean);
      if (requestQuoteIds.length) {
        const requestScope: DomainLoadScope = {
          ...emptyDomainScope(),
          quotes: { kind: "ids", ids: requestQuoteIds },
        };
        const requestQuotes = await loadDomain(state.orgId, requestScope);
        if (token !== screenLoadToken) return;
        applyLoadedDomain(
          requestQuotes,
          { ...plan, replace: {} },
          requestScope,
          loadClock,
        );
      }
    }

    if (
      plan.scope.jobs.kind !== "none" &&
      plan.scope.invoices.kind === "none" &&
      domain.jobs.length
    ) {
      const invoiceScope: DomainLoadScope = {
        ...emptyDomainScope(),
        invoices: { kind: "ids", ids: domain.jobs.map((job) => job.invoiceId).filter((id): id is string => Boolean(id)) },
        creditMemos: true,
      };
      const invoices = await loadDomain(state.orgId, invoiceScope);
      if (token !== screenLoadToken) return;
      applyLoadedDomain(invoices, { ...plan, replace: {} }, invoiceScope, loadClock);
    }

    if (isDemoSeedOrgSlug(state.orgSlug) && state.jobs.length) {
      queueDayOfBoardDensify(state.orgId, state.jobs);
    }
    cacheTechVisitJobs(state.jobs);
    rememberTechWorkspace();
    closeFinishedVisitHours();
    if (isFieldTech(state.membershipRole)) sendWaitingHours();
    screenLoadStatus = "ready";
    screenLoadError = null;
    refreshScreenLoadSnapshot();
    emitWorkspaceChange();
    if (pathname === "/") maybeStartDashboardInsights(token, previousScreenKey);
  } catch (error) {
    if (token !== screenLoadToken) return;
    if (restoreCachedVisitRows()) {
      closeFinishedVisitHours();
      screenLoadStatus = "ready";
      screenLoadError = null;
      refreshScreenLoadSnapshot();
      emitWorkspaceChange();
      if (pathname === "/") maybeStartDashboardInsights(token, previousScreenKey);
      return;
    }
    screenLoadStatus = "error";
    screenLoadError =
      error instanceof Error ? error.message : "Could not load this screen";
    refreshScreenLoadSnapshot();
    emitWorkspaceChange();
  }
}

function dashboardInsightsStillCurrent(token: number, insightsToken: number) {
  return token === screenLoadToken && insightsToken === dashboardInsightsToken;
}

function insightsReadyForCurrentOrg() {
  return (
    dashboardInsightsStatus === "ready" &&
    dashboardInsightsOrgId === state.orgId
  );
}

function resetDashboardInsightsLoad() {
  dashboardInsightsStatus = "idle";
  dashboardInsightsError = null;
  dashboardInsightsToken += 1;
  dashboardInsightsScreenToken = 0;
  dashboardInsightsOrgId = null;
  dashboardInsightsLoadedAt = 0;
  dashboardInsightsPromise = null;
  refreshDashboardInsightsSnapshot();
}

function returnedToDashboard(previousKey: string | null) {
  return !previousKey || !previousKey.startsWith("/?");
}

function maybeStartDashboardInsights(
  token: number,
  previousKey: string | null,
) {
  if (token !== screenLoadToken) return;
  if (!state.orgId) return;
  if (!can(state.membershipRole, "nav.insights")) return;
  if (insightsReadyForCurrentOrg()) {
    const stale =
      dashboardInsightsLoadedAt > 0 &&
      Date.now() - dashboardInsightsLoadedAt > DASHBOARD_INSIGHTS_STALE_MS;
    if (returnedToDashboard(previousKey) && stale) {
      void refreshDashboardInsights();
    }
    return;
  }
  if (
    dashboardInsightsStatus === "loading" &&
    dashboardInsightsScreenToken === token &&
    dashboardInsightsPromise
  ) {
    return;
  }
  void loadDashboardInsights();
}

async function runDashboardInsightsLoad(
  token: number,
  insightsToken: number,
  keepReadyOnFailure: boolean,
) {
  try {
    const plan = dashboardInsightsPlan();
    const loadClock = await beginStoreLoad(plan.scope);
    if (!dashboardInsightsStillCurrent(token, insightsToken)) return;
    const orgId = state.orgId;
    if (!orgId) return;
    const domain = await loadDomain(orgId, plan.scope);
    if (!dashboardInsightsStillCurrent(token, insightsToken)) return;
    if (state.orgId !== orgId) return;
    applyLoadedDomain(domain, plan, plan.scope, loadClock);
    if (!dashboardInsightsStillCurrent(token, insightsToken)) return;
    dashboardInsightsStatus = "ready";
    dashboardInsightsError = null;
    dashboardInsightsOrgId = orgId;
    dashboardInsightsLoadedAt = Date.now();
    refreshDashboardInsightsSnapshot();
    emitWorkspaceChange();
  } catch (error) {
    if (!dashboardInsightsStillCurrent(token, insightsToken)) return;
    if (keepReadyOnFailure && insightsReadyForCurrentOrg()) {
      dashboardInsightsError =
        error instanceof Error ? error.message : "Could not load insights";
      refreshDashboardInsightsSnapshot();
      emitWorkspaceChange();
      return;
    }
    dashboardInsightsStatus = "error";
    dashboardInsightsError =
      error instanceof Error ? error.message : "Could not load insights";
    refreshDashboardInsightsSnapshot();
    emitWorkspaceChange();
  }
}

/** Full Insights rows for office roles. Does not block the Today section. */
export async function loadDashboardInsights(): Promise<void> {
  if (!state.orgId) return;
  if (!can(state.membershipRole, "nav.insights")) return;
  if (insightsReadyForCurrentOrg()) return;
  if (
    dashboardInsightsStatus === "loading" &&
    dashboardInsightsScreenToken === screenLoadToken &&
    dashboardInsightsPromise
  ) {
    await dashboardInsightsPromise;
    return;
  }

  const token = screenLoadToken;
  const insightsToken = ++dashboardInsightsToken;
  dashboardInsightsScreenToken = token;
  dashboardInsightsStatus = "loading";
  dashboardInsightsError = null;
  refreshDashboardInsightsSnapshot();
  emitWorkspaceChange();

  const run = runDashboardInsightsLoad(token, insightsToken, false);
  dashboardInsightsPromise = run;
  try {
    await run;
  } finally {
    if (dashboardInsightsPromise === run) dashboardInsightsPromise = null;
  }
}

export async function refreshDashboardInsights(): Promise<void> {
  if (!state.orgId || !insightsReadyForCurrentOrg()) return;
  if (dashboardInsightsPromise) {
    await dashboardInsightsPromise;
    return;
  }
  const token = screenLoadToken;
  const insightsToken = ++dashboardInsightsToken;
  dashboardInsightsScreenToken = token;
  const run = runDashboardInsightsLoad(token, insightsToken, true);
  dashboardInsightsPromise = run;
  try {
    await run;
  } finally {
    if (dashboardInsightsPromise === run) dashboardInsightsPromise = null;
  }
}

/** Office Dashboard left open: reload Insights rows after 5 minutes. */
export async function refreshDashboardInsightsIfStale(): Promise<void> {
  if (!can(state.membershipRole, "nav.insights")) return;
  if (!insightsReadyForCurrentOrg()) return;
  const stale =
    dashboardInsightsLoadedAt > 0 &&
    Date.now() - dashboardInsightsLoadedAt > DASHBOARD_INSIGHTS_STALE_MS;
  if (!stale) return;
  await refreshDashboardInsights();
}

/** Test hook: pretend the Insights rows were loaded at this time. */
export function setDashboardInsightsLoadedAtForTests(loadedAt: number) {
  dashboardInsightsLoadedAt = loadedAt;
}

/** Test helper: load one job the way a detail page does. */
export async function loadJobDetailForTests(jobId: string): Promise<void> {
  await loadScreenData(`/jobs/${jobId}`);
}

let officeAgreementRowsOrg: string | null = null;

/**
 * Customer book export needs every shop job so Active matches the Customers list.
 * Settings loads customers without jobs, and the stored has_job flag is often stale.
 */
export async function loadCustomerBookJobs(): Promise<void> {
  await ensureWorkspace();
  if (!state.ready) {
    throw new Error("Could not load jobs for the customer book.");
  }
  if (!state.orgId) {
    setState({
      customers: markCustomersActiveFromJobs(state.customers, state.jobs),
    });
    return;
  }

  const scope: DomainLoadScope = {
    ...emptyDomainScope(),
    jobs: { kind: "all" },
  };
  const loadClock = await beginStoreLoad(scope);
  const orgId = state.orgId;
  if (!orgId) {
    throw new Error("Could not load jobs for the customer book.");
  }
  const domain = await loadDomain(orgId, scope);
  if (state.orgId !== orgId) {
    throw new Error("Could not load jobs for the customer book.");
  }
  applyLoadedDomain(
    domain,
    {
      key: screenLoadKey ?? "customer-book-export",
      scope,
      replace: { jobs: true },
      invoicesComplete: false,
    },
    scope,
    loadClock,
  );
}

/** Dispatch modal needs today's jobs, customers, and the roster. */
export async function loadDispatchPickerRows(): Promise<void> {
  if (!state.orgId) return;
  const scope: DomainLoadScope = {
    ...emptyDomainScope(),
    customers: { kind: "all" },
    sites: true,
    members: true,
    crews: true,
    jobs: { kind: "date-or-on-demand", date: todayIsoDate() },
  };
  const loadClock = await beginStoreLoad(scope);
  if (!state.orgId) return;
  const domain = await loadDomain(state.orgId, scope);
  applyLoadedDomain(
    domain,
    {
      key: screenLoadKey ?? "dispatch-picker",
      scope,
      replace: {},
      invoicesComplete: false,
    },
    scope,
    loadClock,
  );
}

/** Office expiry and overage drafts need agreements and pending jobs, not the whole shop. */
export async function loadOfficeAgreementRows(): Promise<void> {
  if (!state.orgId || state.portalOnly) return;
  if (officeAgreementRowsOrg === state.orgId) return;
  const loadClock = await beginStoreLoad({
    ...emptyDomainScope(),
    customers: { kind: "all" },
    jobs: { kind: "all" },
  });
  if (!state.orgId || state.portalOnly) return;
  if (officeAgreementRowsOrg === state.orgId) return;
  const orgId = state.orgId;
  const agreementRes = await client()
    .from("service_agreements")
    .select("customer_id, series_id")
    .eq("organization_id", orgId);
  if (agreementRes.error) {
    if (!missingServiceAgreementsTable(agreementRes.error.message)) {
      throw agreementRes.error;
    }
  }
  const agreementRows = agreementRes.error ? [] : asRows(agreementRes.data);
  const customerIds = [
    ...new Set(
      agreementRows
        .map((row) => (typeof row.customer_id === "string" ? row.customer_id : ""))
        .filter(Boolean),
    ),
  ];
  const seriesIds = [
    ...new Set(
      agreementRows
        .map((row) => (typeof row.series_id === "string" ? row.series_id : ""))
        .filter(Boolean),
    ),
  ];

  if (customerIds.length) {
    const customerScope: DomainLoadScope = {
      ...emptyDomainScope(),
      customers: { kind: "ids", ids: customerIds },
      sites: true,
      notes: true,
      agreements: true,
    };
    const customers = await loadDomain(orgId, customerScope);
    applyLoadedDomain(
      customers,
      {
        key: "office-agreements",
        scope: customerScope,
        replace: {},
        invoicesComplete: false,
      },
      customerScope,
      loadClock,
    );
  }

  const jobScope: DomainLoadScope = {
    ...emptyDomainScope(),
    jobs: seriesIds.length
      ? { kind: "series", seriesIds }
      : { kind: "overage-pending" },
  };
  const seriesJobs = await loadDomain(orgId, jobScope);
  applyLoadedDomain(
    seriesJobs,
    {
      key: "office-agreements",
      scope: jobScope,
      replace: {},
      invoicesComplete: false,
    },
    jobScope,
    loadClock,
  );

  if (seriesIds.length) {
    const pendingScope: DomainLoadScope = {
      ...emptyDomainScope(),
      jobs: { kind: "overage-pending" },
    };
    const pending = await loadDomain(orgId, pendingScope);
    applyLoadedDomain(
      pending,
      {
        key: "office-agreements",
        scope: pendingScope,
        replace: {},
        invoicesComplete: false,
      },
      pendingScope,
      loadClock,
    );
  }

  officeAgreementRowsOrg = orgId;
}

/** Load the customer agreement and every visit in the series before an overage check. */
export async function loadVisitAgreementContext(jobId: string): Promise<void> {
  if (!state.orgId) return;
  const loadClock = await beginStoreLoad({
    ...emptyDomainScope(),
    jobs: { kind: "id", id: jobId },
    customers: { kind: "all" },
  });
  if (!state.orgId) return;
  let job = state.jobs.find((item) => item.id === jobId) ?? null;
  if (!job) {
    const jobScope: DomainLoadScope = {
      ...emptyDomainScope(),
      jobs: { kind: "id", id: jobId },
    };
    const loaded = await loadDomain(state.orgId, jobScope);
    applyLoadedDomain(
      loaded,
      {
        key: "visit-agreement",
        scope: jobScope,
        replace: {},
        invoicesComplete: false,
      },
      jobScope,
      loadClock,
    );
    job = state.jobs.find((item) => item.id === jobId) ?? null;
  }
  if (!job) return;

  if (job.customerId) {
    const customerScope: DomainLoadScope = {
      ...emptyDomainScope(),
      customers: { kind: "id", id: job.customerId },
      sites: true,
      notes: true,
      agreements: true,
    };
    const customer = await loadDomain(state.orgId, customerScope);
    applyLoadedDomain(
      customer,
      {
        key: "visit-agreement",
        scope: customerScope,
        replace: {},
        invoicesComplete: false,
      },
      customerScope,
      loadClock,
    );
  }

  const seriesId =
    job.seriesId ||
    (job.recurrence === "weekly" ||
    job.recurrence === "biweekly" ||
    job.recurrence === "monthly"
      ? job.id
      : null);
  if (!seriesId) return;
  const seriesScope: DomainLoadScope = {
    ...emptyDomainScope(),
    jobs: { kind: "series", seriesIds: [seriesId] },
    invoices: { kind: "customer", customerId: job.customerId || "" },
    creditMemos: true,
  };
  if (!job.customerId) {
    seriesScope.invoices = { kind: "none" };
    seriesScope.creditMemos = false;
  }
  const series = await loadDomain(state.orgId, seriesScope);
  applyLoadedDomain(
    series,
    {
      key: "visit-agreement",
      scope: seriesScope,
      replace: {},
      invoicesComplete: false,
    },
    seriesScope,
    loadClock,
  );
}

/** Load every visit in a repeating series before its schedule changes. Throws when the load fails. */
export async function loadSeriesVisits(jobId: string): Promise<void> {
  const orgId = state.orgId;
  if (!orgId) return;
  const seriesId = state.jobs.find((item) => item.id === jobId)?.seriesId || jobId;
  const scope: DomainLoadScope = {
    ...emptyDomainScope(),
    jobs: { kind: "series", seriesIds: [seriesId] },
  };
  const loadClock = await beginStoreLoad(scope);
  const domain = await loadDomain(orgId, scope);
  if (state.orgId !== orgId) throw new Error("Could not load this series.");
  applyLoadedDomain(
    domain,
    { key: "series-visits", scope, replace: {}, invoicesComplete: false },
    scope,
    loadClock,
  );
}

/**
 * Test hook: replace in-memory workspace rows and mark the store ready.
 * Does not boot Supabase or load demo seeds.
 */
export function setWorkspaceStateForTests(patch: Partial<WorkspaceState>) {
  state = {
    ...state,
    ...patch,
    updatedAt: patch.updatedAt ?? new Date().toISOString(),
  };
  emitWorkspaceChange();
}

function resetWorkspaceMemory() {
  stopTechJobPoll?.();
  if (realtimeChannel) {
    void client().removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
  visitOfflineBootedFromCache = false;
  visitOfflineNeedsReload = false;
  visitOfflineSyncStarted = false;
  visitOfflineSyncTail = Promise.resolve();
  visitOfflineReconnectInFlight = false;
  stopVisitOfflineReconnectPoll();
  visitPhotoCopies.clear();
  visitPhotoUploads.clear();
  visitJobSaveTail.clear();
  paneAvailabilityToken += 1;
  paneAvailabilitySnapshot = { key: null, status: "idle", error: null };
  officeAgreementRowsOrg = null;
  localRowClock = 0;
  localRowTouched.clear();
  localRowRemoved.clear();
  pendingRowWrites.length = 0;
  phoneWorkFlush = null;
  pendingCustomerBalances.clear();
  pendingSideWrites.clear();
  quoteLinksAfterJob.clear();
  invoiceSaveChains.clear();
  ownInvoiceVersionSteps.clear();
  quickBooksSendCounts.clear();
  failedSaves.clear();
  jobsThisTabTriedToAdd.clear();
  clearOwnVersionSteps();
  clearSaveMemory();
  workspaceWriteTail = Promise.resolve();
  applyingLoadedRows = false;
  screenLoadKey = null;
  screenLoadStatus = "idle";
  screenLoadError = null;
  screenLoadToken += 1;
  resetDashboardInsightsLoad();
  refreshScreenLoadSnapshot();
  refreshDashboardInsightsSnapshot();
  state = { ...EMPTY };
  bootPromise = null;
  emitWorkspaceChange();
}

export function resetWorkspace() {
  void clearVisitOfflineCache();
  void clearVisitOfflineServiceWorker();
  void import("@/lib/inventory").then(({ clearInventoryOfflineQueue }) => {
    clearInventoryOfflineQueue();
  });
  resetWorkspaceMemory();
}

/** Test hook: drop in-memory workspace state and keep the visit cache. */
export function resetWorkspaceSessionForTests() {
  resetWorkspaceMemory();
}

type SavedKind =
  | "customers"
  | "members"
  | "crews"
  | "jobs"
  | "quotes"
  | "requests"
  | "settings"
  | "sites"
  | "customer_notes"
  | "customer_staff"
  | "site_staff"
  | "quote_staff";

function editFingerprint(value: unknown): string {
  return JSON.stringify(value, (key, nested) =>
    key === "version" || key === "staffVersion" ? undefined : nested,
  );
}

/** Keep a newer local edit, and take every other field from the saved server copy. */
function keepNewerFields<T extends object>(
  latest: T | undefined,
  saved: T,
  server: T,
  previous?: T,
): T {
  if (!latest) return server;
  const next = { ...server };
  const skip = new Set(["version", "updatedAt", "updated_at", "staffVersion"]);
  for (const key of Object.keys(saved) as Array<keyof T>) {
    if (skip.has(String(key))) continue;
    if (editFingerprint(latest[key]) === editFingerprint(saved[key])) continue;
    // A copy that still matches the value from before this save is old, not a newer edit.
    if (previous && editFingerprint(latest[key]) === editFingerprint(previous[key])) continue;
    next[key] = latest[key];
  }
  const version = versionOf(server);
  return version == null ? next : withVersion(next, version);
}

/**
 * Show the server's copy after a save. While the screen still has a newer edit,
 * keep the version this save made, so a change someone else made since is noticed.
 */
function showServerCopy<T extends { id: string }>(
  latest: T | undefined,
  saved: T,
  server: T,
  savedVersion: number,
): T {
  const next = keepNewerFields(latest, saved, server);
  if (editFingerprint(next) === editFingerprint(server)) return next;
  return withVersion(next, savedVersion);
}

function clearSaveMemory() {
  clearOwnVersionSteps();
  renumberedQuotes.clear();
}

function visitsForSave(job: Job): unknown[] {
  const rowVisits = jobToRow(job, state.orgId ?? "").visits;
  const listed = Array.isArray(rowVisits) ? rowVisits : [];
  return listed.map((visit, index) => {
    const record = visit && typeof visit === "object" ? (visit as Record<string, unknown>) : {};
    const source = job.visits?.[index];
    return { ...record, notes: source?.notes ?? "" };
  });
}

function visitsWithoutNotes(visits: unknown): unknown {
  if (!Array.isArray(visits)) return visits;
  return visits.map((visit) => {
    if (!visit || typeof visit !== "object") return visit;
    const record = { ...(visit as Record<string, unknown>) };
    delete record.notes;
    return record;
  });
}

function visitSlotNotesFrom(visits: unknown): Record<string, string> {
  const notes: Record<string, string> = {};
  if (!Array.isArray(visits)) return notes;
  for (const visit of visits) {
    if (!visit || typeof visit !== "object") continue;
    const record = visit as Record<string, unknown>;
    notes[String(record.index ?? "")] = typeof record.notes === "string" ? record.notes : "";
  }
  return notes;
}

function jobSaveFields(job: Job, orgId: string): Record<string, unknown> {
  const saved = jobForServer(job);
  return {
    ...jobToRow(saved, orgId),
    visits: visitsForSave(saved),
    visit_notes: job.visitNotes,
    internal_notes: job.internalNotes,
    diagnose_notes: job.diagnoseNotes ?? "",
    access_notes: job.accessNotes,
    activity: job.activity ?? [],
    custom_field_values: job.customFieldValues ?? {},
  };
}

function memberSaveFields(member: TeamMember, orgId: string): Record<string, unknown> {
  const row = memberRowWithoutPay(member, orgId);
  if (!canWriteTeamPay(state.membershipRole)) return row;
  return {
    ...row,
    pay_type: member.payType,
    pay_rate_cents: member.payRateCents,
    pay_notes: member.payNotes,
  };
}

function siteSaveFields(site: Site, customerId: string, orgId: string, sortIndex: number) {
  return siteToRow(site, customerId, orgId, sortIndex);
}

function siteStaffFields(site: Site): Record<string, unknown> {
  return { access_notes: site.accessNotes, note: site.note };
}

function noteSaveFields(note: CustomerNote, customerId: string, orgId: string) {
  return noteToRow(note, customerId, orgId);
}

function customerStaffFields(customer: Customer): Record<string, unknown> {
  return {
    tags: customer.tags,
    custom_field_values: customer.customFieldValues ?? {},
    profile: customerStaffToRow(customer, state.orgId ?? "").profile,
  };
}

function quoteStaffFields(quote: Quote): Record<string, unknown> {
  return {
    private_notes: quote.privateNotes,
    activity: quote.activity ?? [],
    custom_field_values: quote.customFieldValues ?? {},
  };
}

function rememberCustomerChildCopies(customer: Customer, orgId: string) {
  const staffVersion = customer.staffVersion;
  if (staffVersion != null) {
    rememberServerCopy("customer_staff", customer.id, staffVersion, customerStaffFields(customer));
  }
  customer.sites.forEach((site, index) => {
    if (site.version != null) {
      rememberServerCopy("sites", site.id, site.version, siteSaveFields(site, customer.id, orgId, index));
    }
    if (site.staffVersion != null) {
      rememberServerCopy("site_staff", site.id, site.staffVersion, siteStaffFields(site));
    }
  });
  for (const note of customer.notes) {
    if (note.version != null) {
      rememberServerCopy("customer_notes", note.id, note.version, noteSaveFields(note, customer.id, orgId));
    }
  }
}

function rememberLoadedSaveCopies(domain: {
  customers: Customer[];
  jobs: Job[];
  members: TeamMember[];
  crews: Crew[];
  quotes: Quote[];
  requests: ServiceRequest[];
  settings?: WorkspaceSettings | null;
}) {
  const orgId = state.orgId;
  if (!orgId) return;
  for (const customer of domain.customers) {
    const version = versionOf(customer);
    if (version != null) {
      rememberServerCopy("customers", customer.id, version, customerToRow(customer, orgId));
    }
  }
  for (const job of domain.jobs) {
    const version = versionOf(job);
    if (version != null) rememberServerCopy("jobs", job.id, version, jobSaveFields(job, orgId));
  }
  for (const member of domain.members) {
    const version = versionOf(member);
    if (version != null) {
      rememberServerCopy("members", member.id, version, memberSaveFields(member, orgId));
    }
  }
  for (const crew of domain.crews) {
    const version = versionOf(crew);
    if (version != null) rememberServerCopy("crews", crew.id, version, crewToRow(crew, orgId));
  }
  for (const quote of domain.quotes) {
    const version = versionOf(quote);
    if (version != null) rememberServerCopy("quotes", quote.id, version, quoteToRow(quote, orgId));
    const staffVersion = quote.staffVersion;
    if (staffVersion != null) {
      rememberServerCopy("quote_staff", quote.id, staffVersion, quoteStaffFields(quote));
    }
  }
  for (const customer of domain.customers) {
    rememberCustomerChildCopies(customer, orgId);
  }
  for (const request of domain.requests) {
    const version = versionOf(request);
    if (version != null) {
      rememberServerCopy("requests", request.id, version, requestToRow(request, orgId));
    }
  }
  if (domain.settings) rememberSettingsCopy(domain.settings);
}

function rememberSettingsCopy(settings: WorkspaceSettings) {
  const orgId = state.orgId;
  const version = versionOf(settings);
  if (!orgId || version == null) return;
  rememberServerCopy("settings", orgId, version, {
    ...(settings as unknown as Record<string, unknown>),
  });
}

type InsertOrAdoptInput = {
  kind: SavedKind;
  id: string;
  fields: Record<string, unknown>;
  screen?: Record<string, unknown>;
  reconcile?: typeof reconcileChangedFields;
  insert: () => Promise<{ code?: string; message?: string } | null>;
  fetch: () => Promise<Record<string, unknown> | null>;
  write: (
    patch: Record<string, unknown>,
    expected: number,
  ) => Promise<number | null>;
};

async function insertOrAdopt(input: InsertOrAdoptInput): Promise<VersionedSaveResult> {
  try {
    return await insertOrAdoptRow(input);
  } catch (error) {
    const { kind, id, screen } = input;
    rememberUnsentEdit({ kind, id, version: undefined, next: input.fields, screen });
    throw error;
  }
}

async function insertOrAdoptRow(input: InsertOrAdoptInput): Promise<VersionedSaveResult> {
  // This tab already added the row, but a later step failed. Never add it twice.
  const landed = serverCopy(input.kind, input.id, 1);
  if (!landed) {
    if (!pendingCreate(input.kind, input.id)) {
      rememberPendingCreate(input.kind, input.id, input.fields);
    }
    const error = await input.insert();
    if (!error) {
      clearPendingCreate(input.kind, input.id);
      rememberServerCopy(input.kind, input.id, 1, { ...input.fields, version: 1 });
      return { status: "saved", version: 1, fields: input.fields, inserted: true };
    }
    if (!isDuplicateWrite(error)) throw error;
  }
  const server = await input.fetch();
  if (!server) return { status: "deleted" };
  const base = landed ?? pendingCreate(input.kind, input.id);
  if (!base) return { status: "missing" };
  const result = await saveVersionedFields({
    kind: input.kind,
    id: input.id,
    // The create's own version, so a later save by someone else is noticed.
    version: Number(base.version ?? 0),
    base,
    next: input.fields,
    screen: input.screen,
    reconcile: input.reconcile,
    write: input.write,
    fetch: input.fetch,
  });
  clearPendingCreate(input.kind, input.id);
  if (result.status !== "saved" || result.version > 0) return result;
  return { ...result, version: Number(server.version ?? 1) };
}

function customerSaveLabel(customer: Customer): string {
  return `Customer ${displayName(customer)}`;
}

function putCustomerInState(customer: Customer) {
  const customers = [...state.customers];
  const index = customers.findIndex((item) => item.id === customer.id);
  if (index >= 0) customers[index] = customer;
  else customers.unshift(customer);
  setState({ customers }, "customers");
}

/** A reloaded customer has no agreements, so keep the ones already shown. */
function putReloadedCustomerInState(customer: Customer, removed?: Customer) {
  const shown = state.customers.find((item) => item.id === customer.id) ?? removed;
  putCustomerInState(
    shown
      ? { ...customer, agreements: shown.agreements, agreementsLoaded: shown.agreementsLoaded }
      : customer,
  );
}

async function reloadCustomerCopy(
  customerId: string,
  orgId: string,
): Promise<Customer | null> {
  const sb = client();
  const { data, error } = await sb
    .from(readTable("customers", state.membershipRole))
    .select("*")
    .eq("id", customerId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const staff = await loadOneStaff(sb, "customer_staff", "customer_id", customerId, orgId);
  const [{ data: siteRows, error: siteError }, { data: noteRows, error: noteError }] =
    await Promise.all([
      sb.from("sites").select("*").eq("customer_id", customerId).eq("organization_id", orgId),
      sb
        .from("customer_notes")
        .select("*")
        .eq("customer_id", customerId)
        .eq("organization_id", orgId),
    ]);
  if (siteError) throw siteError;
  if (noteError) throw noteError;
  const siteList = (siteRows ?? []) as Record<string, unknown>[];
  const siteStaff = await loadStaffMaps(sb, orgId, {
    customers: "none",
    sites: siteList.map((row) => String(row.id)),
    quotes: "none",
    jobs: "none",
    invoices: "none",
  });
  return customerFromRows(
    mergeCustomerStaff(data as Record<string, unknown>, staff),
    siteList.map((row) => siteFromRow(mergeSiteStaff(row, siteStaff.sites.get(String(row.id))))),
    ((noteRows ?? []) as Record<string, unknown>[]).map((row) => noteFromRow(row)),
  );
}

async function fetchTableRow(
  table: "sites" | "customer_notes" | "customer_staff" | "site_staff" | "quote_staff",
  idColumn: string,
  id: string,
  orgId: string,
): Promise<Record<string, unknown> | null> {
  const { data, error } = await client()
    .from(table)
    .select("*")
    .eq(idColumn, id)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) throw error;
  return (data as Record<string, unknown> | null) ?? null;
}

async function writeTablePatch(
  table: "sites" | "customer_notes" | "customer_staff" | "site_staff" | "quote_staff",
  idColumn: string,
  id: string,
  orgId: string,
  patch: Record<string, unknown>,
  expected: number,
): Promise<number | null> {
  const payload = { ...patch };
  delete payload.id;
  delete payload.version;
  delete payload.organization_id;
  const { data, error } = await client()
    .from(table)
    .update(payload)
    .eq(idColumn, id)
    .eq("organization_id", orgId)
    .eq("version", expected)
    .select("version");
  if (error) throw error;
  if (!data || data.length === 0) return null;
  return Number((data[0] as { version?: number }).version ?? expected + 1);
}

function reconcileStaffPatch(
  base: Record<string, unknown>,
  next: Record<string, unknown>,
  server: Record<string, unknown>,
  changed: Record<string, unknown>,
): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(changed)) {
    if (key === "tags") {
      const merged = mergeTagLists(base.tags, next.tags, server.tags);
      if (stable(merged) !== stable(server.tags ?? [])) patch.tags = merged;
      continue;
    }
    if (key === "custom_field_values" || key === "profile") {
      const merged = mergeObjectFields(base[key], next[key], server[key]);
      if (!merged) return null;
      if (stable(merged) !== stable(server[key] ?? {})) patch[key] = merged;
      continue;
    }
    if (key === "activity") {
      const merged = mergeActivityEntries(base.activity, next.activity, server.activity);
      if (!merged) return null;
      if (stable(merged) !== stable(server.activity ?? [])) patch.activity = merged;
      continue;
    }
    const serverValue = stable(server[key] ?? null);
    const baseValue = stable(base[key] ?? null);
    const mineValue = stable(next[key] ?? null);
    if (serverValue !== baseValue && serverValue !== mineValue) return null;
    if (serverValue !== mineValue) patch[key] = changed[key];
  }
  return patch;
}

async function saveStaffFields(input: {
  kind: "customer_staff" | "site_staff" | "quote_staff";
  table: "customer_staff" | "site_staff" | "quote_staff";
  idColumn: string;
  id: string;
  orgId: string;
  version: number | undefined;
  next: Record<string, unknown>;
  screen: Record<string, unknown> | undefined;
  fresh: boolean;
}): Promise<boolean> {
  const fetch = async () => {
    const row = await fetchTableRow(input.table, input.idColumn, input.id, input.orgId);
    if (!row) return null;
    if (input.table === "customer_staff") {
      return {
        tags: Array.isArray(row.tags) ? row.tags : [],
        custom_field_values:
          row.custom_field_values && typeof row.custom_field_values === "object"
            ? row.custom_field_values
            : {},
        profile: customerStaffToRow(
          {
            ...(state.customers.find((item) => item.id === input.id) ?? {
              extraPhones: [],
              extraEmails: [],
              additionalContacts: [],
            }),
            ...customerProfileFromStaff(row.profile),
          } as Customer,
          input.orgId,
        ).profile,
        version: Number(row.version ?? 1),
      };
    }
    return { ...row, version: Number(row.version ?? 1) };
  };
  if (input.fresh || input.version == null) {
    const server = await fetch();
    if (!server) {
      const { error } = await client()
        .from(input.table)
        .update(input.next)
        .eq(input.idColumn, input.id)
        .eq("organization_id", input.orgId);
      if (error) throw error;
      const created = await fetch();
      if (created) {
        rememberServerCopy(input.kind, input.id, Number(created.version ?? 1), created);
      }
      return true;
    }
    // Compare later edits with the first copy seen, not with someone else's newer one.
    if (!pendingCreate(input.kind, input.id)) {
      rememberPendingCreate(input.kind, input.id, server);
    }
  }
  let base =
    input.fresh || input.version == null
      ? pendingCreate(input.kind, input.id)
      : serverCopy(input.kind, input.id, input.version);
  if (!base) {
    const server = await fetch();
    if (!server || Number(server.version) !== input.version) return false;
    rememberServerCopy(input.kind, input.id, Number(server.version), server);
    base = server;
  }
  const result = await saveVersionedFields({
    kind: input.kind,
    id: input.id,
    version: Number(base.version),
    base,
    next: input.next,
    screen: input.screen,
    reconcile: reconcileStaffPatch,
    write: (patch, expected) =>
      writeTablePatch(input.table, input.idColumn, input.id, input.orgId, patch, expected),
    fetch,
  });
  return result.status === "saved";
}

async function saveChildRow(input: {
  kind: "sites" | "customer_notes";
  table: "sites" | "customer_notes";
  id: string;
  orgId: string;
  version: number | undefined;
  next: Record<string, unknown>;
  screen: Record<string, unknown> | undefined;
}): Promise<boolean> {
  const fetch = async () => {
    const row = await fetchTableRow(input.table, "id", input.id, input.orgId);
    if (!row) return null;
    return { ...row, version: Number(row.version ?? 1) };
  };
  const write = (patch: Record<string, unknown>, expected: number) =>
    writeTablePatch(input.table, "id", input.id, input.orgId, patch, expected);
  let base: Record<string, unknown> | null;
  let result: VersionedSaveResult;
  if (input.version == null) {
    // The screen never got this row's version, so it may still need to be added.
    base = serverCopy(input.kind, input.id, 1);
    result = await insertOrAdopt({
      kind: input.kind,
      id: input.id,
      fields: input.next,
      screen: input.screen,
      insert: async () => {
        const row = { ...input.next };
        delete row.version;
        const { error } = await client().from(input.table).insert(row);
        return error;
      },
      fetch,
      write,
    });
  } else {
    base = serverCopy(input.kind, input.id, input.version);
    if (!base) {
      const server = await fetch();
      if (!server) return true;
      if (Number(server.version) !== input.version) return false;
      rememberServerCopy(input.kind, input.id, input.version, server);
      base = server;
    }
    result = await saveVersionedFields({
      kind: input.kind,
      id: input.id,
      version: input.version,
      base,
      next: input.next,
      screen: input.screen,
      write,
      fetch,
    });
  }
  if (result.status === "deleted") {
    // Someone else removed this row. That matters only if this person edited it.
    if (!base) return true;
    const edited = changedFields(
      followOwnWrites(input.kind, input.id, base, input.screen),
      input.next,
    );
    return Object.keys(edited).every((key) => key === "sort_index");
  }
  return result.status === "saved";
}

function customerStaffEdit(customer: Customer, previous: Customer | undefined) {
  return {
    kind: "customer_staff" as const,
    id: customer.id,
    version: customer.staffVersion ?? previous?.staffVersion,
    next: customerStaffFields(customer),
    screen:
      previous && previous.staffVersion === customer.staffVersion
        ? customerStaffFields(previous)
        : undefined,
  };
}

function siteEdits(
  customer: Customer,
  previous: Customer | undefined,
  orgId: string,
  index: number,
) {
  const site = customer.sites[index]!;
  const previousSite = previous?.sites.find(
    (item) => item.id === site.id && item.version === site.version,
  );
  return {
    row: {
      kind: "sites" as const,
      id: site.id,
      version: site.version,
      next: siteSaveFields(site, customer.id, orgId, index),
      screen: previousSite ? siteSaveFields(previousSite, customer.id, orgId, index) : undefined,
    },
    staff: {
      kind: "site_staff" as const,
      id: site.id,
      version: site.staffVersion,
      next: siteStaffFields(site),
      screen:
        previousSite && previousSite.staffVersion === site.staffVersion
          ? siteStaffFields(previousSite)
          : undefined,
    },
  };
}

function noteEdit(
  note: Customer["notes"][number],
  customer: Customer,
  previous: Customer | undefined,
  orgId: string,
) {
  const previousNote = previous?.notes.find(
    (item) => item.id === note.id && item.version === note.version,
  );
  return {
    kind: "customer_notes" as const,
    id: note.id,
    version: note.version,
    next: noteSaveFields(note, customer.id, orgId),
    screen: previousNote ? noteSaveFields(previousNote, customer.id, orgId) : undefined,
  };
}

/** A customer save stopped partway. Remember every part the screen still shows. */
function rememberUnsentCustomer(
  customer: Customer,
  previous: Customer | undefined,
  orgId: string,
) {
  const version = versionOf(customer);
  const edits: RecordEdit[] = [
    {
      kind: "customers",
      id: customer.id,
      version,
      next: customerToRow(customer, orgId),
      screen:
        previous && versionOf(previous) === version ? customerToRow(previous, orgId) : undefined,
    },
    customerStaffEdit(customer, previous),
  ];
  if (customer.sitesLoaded !== false) {
    for (const index of customer.sites.keys()) {
      const { row, staff } = siteEdits(customer, previous, orgId, index);
      edits.push(row, staff);
    }
  }
  if (customer.notesLoaded !== false) {
    for (const note of customer.notes) edits.push(noteEdit(note, customer, previous, orgId));
  }
  edits.forEach(rememberUnsentEdit);
}

async function persistCustomerChildren(
  customer: Customer,
  previous: Customer | undefined,
  orgId: string,
  fresh: boolean,
): Promise<boolean> {
  const staffSaved = await saveStaffFields({
    ...customerStaffEdit(customer, previous),
    table: "customer_staff",
    idColumn: "customer_id",
    orgId,
    fresh,
  });
  if (!staffSaved) return false;

  const sitesLoaded = customer.sitesLoaded !== false;
  if (sitesLoaded) {
    for (const [index, site] of customer.sites.entries()) {
      const edits = siteEdits(customer, previous, orgId, index);
      const saved = await saveChildRow({ ...edits.row, table: "sites", orgId });
      if (!saved) return false;
      const staffSavedSite = await saveStaffFields({
        ...edits.staff,
        table: "site_staff",
        idColumn: "site_id",
        orgId,
        fresh: site.version == null,
      });
      if (!staffSavedSite) return false;
    }
    for (const site of previous?.sites ?? []) {
      if (customer.sites.some((item) => item.id === site.id)) continue;
      const existing = await fetchTableRow("sites", "id", site.id, orgId);
      if (!existing) continue;
      const siteVersion = Number(existing.version ?? 1);
      confirmLostWrites("sites", site.id, existing);
      if (
        site.version != null &&
        !onlyOwnVersionsSince("sites", site.id, site.version, siteVersion)
      ) {
        return false;
      }
      let remove = client()
        .from("sites")
        .delete()
        .eq("id", site.id)
        .eq("organization_id", orgId)
        .eq("customer_id", customer.id);
      if (site.version != null) remove = remove.eq("version", siteVersion);
      const { error } = await remove;
      if (error) throw error;
      forgetRecord("sites", site.id);
    }
  }

  const notesLoaded = customer.notesLoaded !== false;
  if (notesLoaded) {
    for (const note of customer.notes) {
      const saved = await saveChildRow({
        ...noteEdit(note, customer, previous, orgId),
        table: "customer_notes",
        orgId,
      });
      if (!saved) return false;
    }
    for (const note of previous?.notes ?? []) {
      if (customer.notes.some((item) => item.id === note.id)) continue;
      const existing = await fetchTableRow("customer_notes", "id", note.id, orgId);
      if (!existing) continue;
      const noteVersion = Number(existing.version ?? 1);
      confirmLostWrites("customer_notes", note.id, existing);
      if (
        note.version != null &&
        !onlyOwnVersionsSince("customer_notes", note.id, note.version, noteVersion)
      ) {
        return false;
      }
      let remove = client()
        .from("customer_notes")
        .delete()
        .eq("id", note.id)
        .eq("organization_id", orgId)
        .eq("customer_id", customer.id);
      if (note.version != null) remove = remove.eq("version", noteVersion);
      const { error } = await remove;
      if (error) throw error;
      forgetRecord("customer_notes", note.id);
    }
  }
  return true;
}

async function fetchCustomerFields(
  customerId: string,
  orgId: string,
): Promise<Record<string, unknown> | null> {
  const theirs = await reloadCustomerCopy(customerId, orgId);
  if (!theirs) return null;
  return { ...customerToRow(theirs, orgId), version: versionOf(theirs) ?? 1 };
}

async function writeCustomerPatch(
  customerId: string,
  orgId: string,
  patch: Record<string, unknown>,
  expected: number,
): Promise<number | null> {
  const { data, error } = await client()
    .from("customers")
    .update(patch)
    .eq("id", customerId)
    .eq("organization_id", orgId)
    .eq("version", expected)
    .select("version");
  if (error) throw error;
  if (!data || data.length === 0) return null;
  return Number((data[0] as { version?: number }).version ?? expected + 1);
}

async function persistCustomer(customer: Customer, previous?: Customer) {
  try {
    await persistCustomerRows(customer, previous);
  } catch (error) {
    if (state.orgId) rememberUnsentCustomer(customer, previous, state.orgId);
    throw error;
  }
}

async function persistCustomerRows(customer: Customer, previous?: Customer) {
  const orgId = requireOrg();
  const sb = client();
  const row = customerToRow(customer, orgId);
  delete row.version;
  const version = versionOf(customer);
  const screen =
    previous && versionOf(previous) === version ? customerToRow(previous, orgId) : undefined;

  const finish = async (result: VersionedSaveResult) => {
    if (result.status === "saved") {
      const childrenSaved = await persistCustomerChildren(
        customer,
        previous,
        orgId,
        result.inserted === true,
      );
      if (!childrenSaved) {
        const theirs = await reloadCustomerCopy(customer.id, orgId);
        if (theirs) putReloadedCustomerInState(theirs);
        setState({ saveNotice: staleSaveNotice(customerSaveLabel(customer)) });
        return false;
      }
      const current = state.customers.find((item) => item.id === customer.id);
      if (result.inserted) {
        const savedCustomer = withVersion(
          {
            ...customer,
            staffVersion: 1,
            sites: customer.sites.map((site) => ({ ...site, version: 1, staffVersion: 1 })),
            notes: customer.notes.map((note) => ({ ...note, version: 1 })),
          },
          result.version,
        );
        putCustomerInState(keepNewerFields(current, customer, savedCustomer));
        rememberServerCopy("customers", customer.id, result.version, customerToRow(savedCustomer, orgId));
        rememberCustomerChildCopies(savedCustomer, orgId);
        return true;
      }
      const theirs = await reloadCustomerCopy(customer.id, orgId);
      if (theirs) {
        putReloadedCustomerInState(keepNewerFields(current, customer, theirs, previous));
        rememberCustomerChildCopies(theirs, orgId);
      } else if (current && (current === customer || versionOf(current) === version)) {
        putCustomerInState(withVersion(current, result.version));
      }
      return true;
    }
    if (result.status === "deleted") {
      setState({
        customers: state.customers.filter((item) => item.id !== customer.id),
        saveNotice: deletedSaveNotice(customerSaveLabel(customer)),
      });
      return false;
    }
    if (result.status === "refused") {
      const theirs = await reloadCustomerCopy(customer.id, orgId);
      if (theirs) putReloadedCustomerInState(theirs);
      setState({ saveNotice: staleSaveNotice(customerSaveLabel(customer)) });
      return false;
    }
    setState({ saveNotice: staleSaveNotice(customerSaveLabel(customer)) });
    return false;
  };

  if (version == null) {
    const result = await insertOrAdopt({
      kind: "customers",
      id: customer.id,
      fields: row,
      screen,
      insert: async () => {
        const { error } = await sb.from("customers").insert(row);
        return error;
      },
      fetch: () => fetchCustomerFields(customer.id, orgId),
      write: (patch, expected) => writeCustomerPatch(customer.id, orgId, patch, expected),
    });
    await finish(result);
    return;
  }

  let base = serverCopy("customers", customer.id, version);
  if (!base) {
    const fresh = await fetchCustomerFields(customer.id, orgId);
    if (fresh && Number(fresh.version) === version) {
      rememberServerCopy("customers", customer.id, version, fresh);
      base = fresh;
    }
  }
  if (!base) {
    setState({ saveNotice: staleSaveNotice(customerSaveLabel(customer)) });
    return;
  }
  const result = await saveVersionedFields({
    kind: "customers",
    id: customer.id,
    version,
    base,
    next: row,
    screen,
    write: (patch, expected) => writeCustomerPatch(customer.id, orgId, patch, expected),
    fetch: () => fetchCustomerFields(customer.id, orgId),
  });
  await finish(result);
}

/** Adding a job marks the customer active without rewriting the customer. */
export function workspaceMarkCustomerHasJob(customerId: string) {
  const customer = state.customers.find((item) => item.id === customerId);
  if (customer && !customer.hasJob) {
    putCustomerInState({ ...customer, hasJob: true });
  }
  if (!state.orgId) return;
  const orgId = state.orgId;
  const loaded = versionOf(customer) ?? 1;
  queue(async () => {
    const unsaved = state.customers.find((item) => item.id === customerId);
    if (unsaved && versionOf(unsaved) == null) {
      await persistCustomer({ ...unsaved, hasJob: true });
      const saved = state.customers.find((item) => item.id === customerId);
      if (!saved || versionOf(saved) == null) return;
    }
    const expected = expectedVersion("customers", customerId, loaded);
    const { error } = await client()
      .from("customers")
      .update({ has_job: true })
      .eq("id", customerId)
      .eq("organization_id", orgId);
    if (error) throw error;
    await rememberCustomerVersion(customerId, orgId, expected);
  }, [{ collection: "customers", id: customerId }], customer ? customerSaveLabel(customer) : "Customer", `customers:${customerId}`);
}

/** A side write bumped the customer row. Follow that version in this tab. */
async function rememberCustomerVersion(
  customerId: string,
  orgId: string,
  fromVersion: number,
) {
  const { data, error } = await client()
    .from("customers")
    .select("version")
    .eq("id", customerId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) throw error;
  const saved = Number((data as { version?: number } | null)?.version);
  if (!Number.isFinite(saved) || saved === fromVersion) return;
  // This write adds one. A higher version means the copy in this tab is old.
  const theirs = await reloadCustomerCopy(customerId, orgId);
  if (theirs) {
    const version = versionOf(theirs);
    if (version != null) {
      rememberServerCopy("customers", customerId, version, customerToRow(theirs, orgId));
    }
  }
  if (saved !== fromVersion + 1) {
    if (theirs) putReloadedCustomerInState(theirs);
    return;
  }
  rememberVersionStep("customers", customerId, fromVersion, saved);
  const current = state.customers.find((item) => item.id === customerId);
  if (current) putCustomerInState(withVersion(current, saved));
}

/** Update one customer's unpaid balance without rewriting notes or sites. */
export async function workspaceSetCustomerUnpaidCents(
  customerId: string,
  unpaidCents: number,
): Promise<void> {
  const current = state.customers.find((customer) => customer.id === customerId);
  if (current && current.unpaidCents !== unpaidCents) {
    setState(
      {
        customers: state.customers.map((customer) =>
          customer.id === customerId
            ? { ...customer, unpaidCents, updatedAt: new Date().toISOString() }
            : customer,
        ),
      },
      "customers",
    );
  }
  if (!state.orgId) return;
  const orgId = state.orgId;
  pendingCustomerBalances.set(
    customerId,
    (pendingCustomerBalances.get(customerId) ?? 0) + 1,
  );
  const loaded = versionOf(current) ?? 1;
  const write = (async () => {
    const expected = expectedVersion("customers", customerId, loaded);
    const { error } = await client()
      .from("customers")
      .update({
        unpaid_cents: unpaidCents,
        updated_at: new Date().toISOString(),
      })
      .eq("id", customerId)
      .eq("organization_id", orgId);
    if (error) throw error;
    await rememberCustomerVersion(customerId, orgId, expected);
  })();
  pendingSideWrites.add(write);
  try {
    await write;
  } finally {
    pendingSideWrites.delete(write);
    const left = (pendingCustomerBalances.get(customerId) ?? 1) - 1;
    if (left <= 0) pendingCustomerBalances.delete(customerId);
    else pendingCustomerBalances.set(customerId, left);
    localRowClock += 1;
    localRowTouched.set(rowKey("customers", customerId), localRowClock);
  }
}

/** Read every invoice for one customer so the unpaid balance can be recomputed. */
export async function loadCustomerInvoicesForBalance(
  customerId: string,
): Promise<Invoice[]> {
  if (!state.orgId) {
    return state.invoices.filter((invoice) => invoice.customerId === customerId);
  }
  const scope: DomainLoadScope = {
    ...emptyDomainScope(),
    invoices: { kind: "customer", customerId },
    creditMemos: true,
  };
  const loadClock = await beginStoreLoad(scope);
  if (!state.orgId) {
    return state.invoices.filter((invoice) => invoice.customerId === customerId);
  }
  const domain = await loadDomain(state.orgId, scope);
  applyLoadedDomain(
    domain,
    {
      key: "customer-balance",
      scope,
      replace: {},
      invoicesComplete: false,
    },
    scope,
    loadClock,
  );
  return state.invoices.filter((invoice) => invoice.customerId === customerId);
}

function missingServiceAgreementsTable(message: string | undefined): boolean {
  return /service_agreements|schema cache|does not exist/i.test(message || "");
}

/** Save one agreement. Customer saves do not rewrite the agreement list. */
export function workspaceUpsertServiceAgreement(agreement: ServiceAgreement) {
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const { error } = await client()
      .from("service_agreements")
      .upsert(agreementToRow(agreement, orgId), { onConflict: "id" });
    if (error && !missingServiceAgreementsTable(error.message)) throw error;
  }, [], `Agreement ${agreement.name || "this agreement"}`, `service-agreements:${agreement.id}`);
}

function clearStoredInviteToken() {
  clearInviteToken();
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(INVITE_TOKEN_KEY);
  }
}

async function saveInviteTokenToUserMetadata(
  sb: SupabaseClient,
  user: { user_metadata?: Record<string, unknown> | null },
  token: string | null,
) {
  const current =
    typeof user.user_metadata?.invite_token === "string"
      ? user.user_metadata.invite_token.trim()
      : "";
  if (current === (token ?? "")) return;
  try {
    const updateUser = sb.auth.updateUser?.bind(sb.auth);
    if (!updateUser) return;
    const { data, error } = await updateUser({
      data: { invite_token: token },
    });
    if (!error && data.user) {
      Object.assign(user, data.user);
    }
  } catch {
    // Failing to update the account must not block boot.
  }
}

async function readExistingMembershipOrgId(
  sb: SupabaseClient,
  userId: string,
): Promise<string | null> {
  const { data } = await sb
    .from("organization_members")
    .select("organization_id")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return data?.organization_id ? String(data.organization_id) : null;
}

async function joinWorkspaceOnServer(input: {
  inviteToken?: string;
  joinSlug?: string;
  joinRole?: string | null;
}): Promise<{ organizationId: string | null; error: string | null }> {
  const response = await fetch("/api/team/join", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    organizationId?: string;
    error?: string;
  };
  if (!response.ok || !body.organizationId) {
    return {
      organizationId: null,
      error: body.error || "Could not join workspace",
    };
  }
  return { organizationId: body.organizationId, error: null };
}

function syncBillingSeats(orgId: string) {
  if (typeof window === "undefined") return;
  void fetch("/api/billing/seats", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-jobsflow-org-id": orgId,
    },
    body: JSON.stringify({ orgId }),
  }).catch(() => {
    // Seat sync is best-effort; the next billing status load recounts.
  });
}

let workspaceWriteTail: Promise<void> = Promise.resolve();

const pendingSideWrites = new Set<Promise<void>>();
const pendingCustomerBalances = new Map<string, number>();

type FailedSave = {
  task: () => Promise<void>;
  rows: PendingRowWrite["rows"];
  label: string;
  key: string;
};
const failedSaves = new Map<string, FailedSave>();
const quoteLinksAfterJob = new Map<string, Quote>();

function publishFailedSaves() {
  setState({
    failedSaveLabels: [...new Set([...failedSaves.values()].map((item) => item.label))],
  });
}

function failedKeys(rows: PendingRowWrite["rows"], key: string) {
  if (key === "team") return [key];
  return rows.length ? rows.map((row) => rowKey(row.collection, row.id)) : [key];
}

function labelForRow(row: PendingRowWrite["rows"][number], fallback: string) {
  if (row.collection === "customers") {
    const customer = state.customers.find((item) => item.id === row.id);
    return customer ? customerSaveLabel(customer) : fallback;
  }
  if (row.collection === "members") {
    const member = state.members.find((item) => item.id === row.id);
    return member
      ? `Team member ${member.fullName || "this person"}`
      : fallback;
  }
  if (row.collection === "crews") {
    const crew = state.crews.find((item) => item.id === row.id);
    return crew ? `Crew ${crew.name || "this crew"}` : fallback;
  }
  if (row.collection === "jobs") {
    const job = state.jobs.find((item) => item.id === row.id);
    return job ? jobSaveLabel(job) : fallback;
  }
  if (row.collection === "quotes") {
    const quote = state.quotes.find((item) => item.id === row.id);
    return quote ? `Quote #${quote.number}` : fallback;
  }
  if (row.collection === "requests") {
    const request = state.requests.find((item) => item.id === row.id);
    return `Request ${request?.title.trim() || "this request"}`;
  }
  return fallback;
}

function rememberFailedSave(
  task: () => Promise<void>,
  rows: PendingRowWrite["rows"],
  label: string,
  key: string,
) {
  if (!rows.length || key === "team") failedSaves.set(key, { task, rows, label, key });
  else {
    for (const row of rows) {
      const itemKey = rowKey(row.collection, row.id);
      failedSaves.set(itemKey, { task, rows, label: labelForRow(row, label), key: itemKey });
    }
  }
  publishFailedSaves();
}

function forgetFailedSaves(rows: PendingRowWrite["rows"], key: string) {
  let changed = false;
  for (const itemKey of failedKeys(rows, key)) {
    if (failedSaves.delete(itemKey)) changed = true;
  }
  if (changed) publishFailedSaves();
}

function storedListHasRows(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return false;
  }
}

function phoneHasWaitingWork(): boolean {
  if (listPendingVisitJobs().length || listRefusedVisitJobs().length) return true;
  const orgId = state.orgId;
  const userId = state.userId;
  if (orgId && userId) {
    if (storedListHasRows(`jobsflow.inventory-pending-patches.v2.${orgId}.${userId}`)) {
      return true;
    }
  }
  const hoursKey = orgId
    ? `proflow.timesheets.pending.v1:${orgId}`
    : "proflow.timesheets.pending.v1";
  return storedListHasRows(hoursKey);
}

/** True while a queued save is running or a failed save is waiting. */
export function workspaceHasUnsavedSaves(): boolean {
  return pendingRowWrites.length > 0 || failedSaves.size > 0 || phoneHasWaitingWork();
}

function visitSaveRefused(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : String((error as { message?: string } | null)?.message ?? "");
  return message.includes("You are not assigned to this job");
}

function keepRefusedVisit(job: Job) {
  markVisitJobRefused(job);
  setState(
    {
      jobs: state.jobs.map((item) => (item.id === job.id ? job : item)),
    },
    "jobs",
  );
}

let phoneWorkFlush: Promise<void> | null = null;

/** Send waiting phone work before sign-out. */
export async function workspaceFlushWaitingWork(): Promise<void> {
  if (browserIsOffline()) return;
  if (phoneWorkFlush) return phoneWorkFlush;
  phoneWorkFlush = (async () => {
    retryFailedSaves();
    await workspaceWritesSettled();
    await flushVisitOfflineQueue();
    await workspaceWritesSettled();
    await import("@/lib/inventory")
      .then(({ sendQueuedInventoryWrites }) => sendQueuedInventoryWrites())
      .catch(() => undefined);
    await import("@/lib/timesheets")
      .then(({ sendPendingTimesheetSaves }) => sendPendingTimesheetSaves())
      .catch(() => undefined);
  })().finally(() => {
    phoneWorkFlush = null;
  });
  return phoneWorkFlush;
}

export async function workspaceDropRefusedVisit(jobId: string) {
  dropVisitOfflineJob(jobId);
  const orgId = state.orgId;
  if (!orgId) return;
  const stored = await reloadJobCopy(jobId, orgId).catch(() => null);
  if (!stored) return;
  setState(
    {
      jobs: state.jobs.map((job) => (job.id === jobId ? stored : job)),
    },
    "jobs",
  );
}

/** True when the last save of this row failed and is still waiting. */
export function workspaceSaveFailed(collection: string, id: string): boolean {
  return failedSaves.has(rowKey(collection, id));
}

export function retryFailedSaves() {
  const pending = [...failedSaves.values()];
  failedSaves.clear();
  publishFailedSaves();
  const seen = new Set<() => Promise<void>>();
  for (const item of pending) {
    if (seen.has(item.task)) continue;
    seen.add(item.task);
    queue(item.task, item.rows, item.label, item.key);
  }
  void workspaceWritesSettled().then(() => sendWaitingHours());
}

export function dismissFailedSaves() {
  failedSaves.clear();
  publishFailedSaves();
}

function queue(
  task: () => Promise<void>,
  rows: PendingRowWrite["rows"],
  label: string,
  key: string,
) {
  let finish: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const pending: PendingRowWrite = { rows, done };
  pendingRowWrites.push(pending);
  workspaceWriteTail = workspaceWriteTail
    .then(task)
    .then(() => {
      forgetFailedSaves(rows, key);
    })
    .catch((error) => {
      console.error("[proflow workspace]", error);
      const message = error instanceof Error ? error.message : "Save failed";
      setState({ error: message });
      if (message !== CONTACT_FORM_SLUG_TAKEN) rememberFailedSave(task, rows, label, key);
    })
    .finally(() => {
      const index = pendingRowWrites.indexOf(pending);
      if (index >= 0) pendingRowWrites.splice(index, 1);
      // A load that stopped waiting may already have read the old rows.
      // Mark the saved rows touched so that load cannot put those rows back.
      for (const row of rows) {
        localRowClock += 1;
        localRowTouched.set(rowKey(row.collection, row.id), localRowClock);
      }
      finish();
    });
}

function rowsChanged<T extends { id: string }>(previous: T | undefined, next: T) {
  return !previous || JSON.stringify(previous) !== JSON.stringify(next);
}

/** Wait until queued workspace writes and invoice saves have landed. */
export async function workspaceWritesSettled(): Promise<void> {
  await visitOfflineSyncTail;
  await workspaceWriteTail;
  await Promise.all([...invoiceSaveChains.values(), ...pendingSideWrites]);
}

export function workspaceDeleteCustomer(customerId: string) {
  const customer = state.customers.find((item) => item.id === customerId);
  setState(
    {
      customers: state.customers.filter((item) => item.id !== customerId),
    },
    "customers",
  );
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const { error } = await client()
      .from("customers")
      .delete()
      .eq("id", customerId)
      .eq("organization_id", orgId);
    if (error) {
      const message =
        typeof error === "object" && error && "message" in error
          ? String((error as { message: unknown }).message)
          : "";
      if (message === "customer_has_records") {
        const theirs = await reloadCustomerCopy(customerId, orgId);
        if (theirs) putReloadedCustomerInState(theirs, customer);
        const name = customer ? displayName(customer) : "This customer";
        setState({
          saveNotice: `${name} wasn't deleted because they have jobs, quotes, invoices, assessments or linked customers. You can archive them instead.`,
        });
        return;
      }
      throw error;
    }
    forgetRecord("customers", customerId);
  }, [{ collection: "customers", id: customerId }], customer ? customerSaveLabel(customer) : "Customer", `customers:${customerId}`);
}

export function workspaceUpsertCustomer(customer: Customer) {
  const previous = state.customers.find((item) => item.id === customer.id);
  const customers = [...state.customers];
  const index = customers.findIndex((item) => item.id === customer.id);
  if (index >= 0) customers[index] = customer;
  else customers.unshift(customer);
  setState({ customers }, "customers");
  if (state.orgId) {
    queue(() => persistCustomer(customer, previous), [
      { collection: "customers", id: customer.id },
    ], customerSaveLabel(customer), `customers:${customer.id}`);
  }
}

export function workspaceReplaceCustomers(customers: Customer[]) {
  const previousById = new Map(state.customers.map((customer) => [customer.id, customer]));
  const changed = customers.filter((customer) =>
    rowsChanged(previousById.get(customer.id), customer),
  );
  setState({ customers }, "customers");
  if (!state.orgId || !changed.length) return;
  queue(async () => {
    for (const customer of changed) {
      await persistCustomer(customer, previousById.get(customer.id));
    }
  }, changed.map((customer) => ({ collection: "customers" as const, id: customer.id })), changed.map(customerSaveLabel).join(", "), `customers:${changed.map((customer) => customer.id).join(",")}`);
}

export function workspaceUpsertMember(member: TeamMember) {
  const previousMembers = state.members;
  const membershipRole = state.membershipRole;
  const members = [...state.members];
  const index = members.findIndex((item) => item.id === member.id);
  if (index >= 0) members[index] = member;
  else members.unshift(member);
  setState({ members }, "team");
  if (state.orgId) {
    const orgId = state.orgId;
    queue(async () => {
      const outcomes = await persistTeamMembers(
        client() as never,
        orgId,
        [member],
        previousMembers,
        membershipRole,
      );
      await applyTeamSaveOutcomes([member], outcomes, orgId);
      syncBillingSeats(orgId);
    }, [{ collection: "members", id: member.id }], `Team member ${member.fullName || "this person"}`, `members:${member.id}`);
  }
}

async function applyTeamSaveOutcomes(
  members: TeamMember[],
  outcomes: Array<{ status: "saved"; version: number } | { status: "stale"; version: number } | { status: "deleted" }>,
  orgId: string,
) {
  for (let index = 0; index < members.length; index += 1) {
    const member = members[index]!;
    const outcome = outcomes[index];
    if (!outcome || outcome.status === "saved") {
      if (outcome?.status === "saved") {
        const current = state.members.find((item) => item.id === member.id);
        const { data, error } = await client()
          .from("team_members_visible")
          .select("*")
          .eq("id", member.id)
          .eq("organization_id", orgId)
          .maybeSingle();
        if (error) throw error;
        if (data) {
          const theirs = memberFromRow(data as Record<string, unknown>);
          const version = versionOf(theirs) ?? outcome.version;
          rememberServerCopy("members", member.id, version, memberSaveFields(theirs, orgId));
          const merged = showServerCopy(current, member, { ...theirs, version }, outcome.version);
          setState({
            members: state.members.map((item) => (item.id === member.id ? merged : item)),
          }, "team");
        } else if (current) {
          setState({
            members: state.members.map((item) =>
              item.id === member.id ? withVersion(item, outcome.version) : item,
            ),
          }, "team");
        }
      }
      continue;
    }
    const label = `Team member ${member.fullName || "this person"}`;
    if (outcome.status === "deleted") {
      setState({
        members: state.members.filter((item) => item.id !== member.id),
        saveNotice: deletedSaveNotice(label),
      });
      continue;
    }
    const { data, error } = await client()
      .from("team_members_visible")
      .select("*")
      .eq("id", member.id)
      .eq("organization_id", orgId)
      .maybeSingle();
    if (error) throw error;
    if (data) {
      const theirs = memberFromRow(data as Record<string, unknown>);
      const version = versionOf(theirs);
      if (version != null) {
        rememberServerCopy("members", member.id, version, memberSaveFields(theirs, orgId));
      }
      setState({
        members: state.members.map((item) => (item.id === member.id ? theirs : item)),
        saveNotice: staleSaveNotice(label),
      });
    } else {
      setState({ saveNotice: staleSaveNotice(label) });
    }
  }
}

async function fetchCrewFields(crewId: string, orgId: string) {
  const { data, error } = await client()
    .from("crews")
    .select("*")
    .eq("id", crewId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const crew = crewFromRow(data as Record<string, unknown>);
  const version = versionOf(crew) ?? 1;
  const fields = { ...crewToRow(crew, orgId), version };
  rememberServerCopy("crews", crewId, version, fields);
  return fields;
}

async function writeCrewPatch(
  crewId: string,
  orgId: string,
  patch: Record<string, unknown>,
  expected: number,
) {
  const { data, error } = await client()
    .from("crews")
    .update(patch)
    .eq("id", crewId)
    .eq("organization_id", orgId)
    .eq("version", expected)
    .select("version");
  if (error) throw error;
  if (!data || data.length === 0) return null;
  return Number((data[0] as { version?: number }).version ?? expected + 1);
}

function crewEdit(crew: Crew, previous: Crew | undefined, orgId: string) {
  const next = crewToRow(crew, orgId);
  delete next.version;
  const version = versionOf(crew);
  return {
    kind: "crews" as const,
    id: crew.id,
    version,
    next,
    screen:
      previous && versionOf(previous) === version ? crewToRow(previous, orgId) : undefined,
  };
}

async function persistCrew(crew: Crew, previous: Crew | undefined, orgId: string) {
  const sb = client();
  const { next: row, version, screen } = crewEdit(crew, previous, orgId);
  const label = `Crew ${crew.name || "this crew"}`;
  const apply = async (result: VersionedSaveResult) => {
    if (result.status === "saved") {
      const fresh = await fetchCrewFields(crew.id, orgId);
      const current = state.crews.find((item) => item.id === crew.id);
      setState({
        crews: state.crews.map((item) =>
          item.id === crew.id
            ? fresh
              ? showServerCopy(current, crew, crewFromRow(fresh), result.version)
              : withVersion(item, result.version)
            : item,
        ),
      }, "team");
      return;
    }
    if (result.status === "deleted") {
      setState({
        crews: state.crews.filter((item) => item.id !== crew.id),
        saveNotice: deletedSaveNotice(label),
      });
      return;
    }
    const fresh = await fetchCrewFields(crew.id, orgId);
    setState({
      crews: fresh
        ? state.crews.map((item) =>
            item.id === crew.id ? crewFromRow(fresh) : item,
          )
        : state.crews,
      saveNotice: staleSaveNotice(label),
    });
  };
  if (version == null) {
    await apply(
      await insertOrAdopt({
        kind: "crews",
        id: crew.id,
        fields: row,
        screen,
        insert: async () => {
          const { error } = await sb.from("crews").insert(row);
          return error;
        },
        fetch: () => fetchCrewFields(crew.id, orgId),
        write: (patch, expected) => writeCrewPatch(crew.id, orgId, patch, expected),
      }),
    );
    return;
  }
  const base = serverCopy("crews", crew.id, version);
  if (!base) {
    setState({ saveNotice: staleSaveNotice(label) });
    return;
  }
  await apply(
    await saveVersionedFields({
      kind: "crews",
      id: crew.id,
      version,
      base,
      next: row,
      screen,
      write: (patch, expected) => writeCrewPatch(crew.id, orgId, patch, expected),
      fetch: () => fetchCrewFields(crew.id, orgId),
    }),
  );
}

export function workspaceReplaceTeam(members: TeamMember[], crews: Crew[]) {
  const previousMembers = state.members;
  const previousCrews = state.crews;
  const membershipRole = state.membershipRole;
  setState({ members, crews }, "team");
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const sb = client();
    const previousCrewById = new Map(previousCrews.map((crew) => [crew.id, crew]));
    try {
      const outcomes = await persistTeamMembers(
        sb as never,
        orgId,
        members,
        previousMembers,
        membershipRole,
      );
      await applyTeamSaveOutcomes(members, outcomes, orgId);
      for (const crew of crews) {
        await persistCrew(crew, previousCrewById.get(crew.id), orgId);
      }
    } catch (error) {
      for (const crew of crews) {
        rememberUnsentEdit(crewEdit(crew, previousCrewById.get(crew.id), orgId));
      }
      throw error;
    }
    syncBillingSeats(orgId);
  }, [
    ...members.map((member) => ({ collection: "members" as const, id: member.id })),
    ...crews.map((crew) => ({ collection: "crews" as const, id: crew.id })),
  ], "Team changes", "team");
}

export function workspaceDeleteMember(memberId: string) {
  const member = state.members.find((item) => item.id === memberId);
  setState(
    { members: state.members.filter((item) => item.id !== memberId) },
    "team",
  );
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const { error } = await client()
      .from("team_members")
      .delete()
      .eq("id", memberId)
      .eq("organization_id", orgId);
    if (error) throw error;
    syncBillingSeats(orgId);
  }, [{ collection: "members", id: memberId }], `Team member ${member?.fullName || "this person"}`, `members:${memberId}`);
}

export function workspaceUpsertCrew(crew: Crew) {
  const previous = state.crews.find((item) => item.id === crew.id);
  const crews = [...state.crews];
  const index = crews.findIndex((item) => item.id === crew.id);
  if (index >= 0) crews[index] = crew;
  else crews.unshift(crew);
  setState({ crews }, "team");
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(() => persistCrew(crew, previous, orgId), [
    { collection: "crews", id: crew.id },
  ], `Crew ${crew.name || "this crew"}`, `crews:${crew.id}`);
}

export function workspaceDeleteCrew(crewId: string) {
  const crew = state.crews.find((item) => item.id === crewId);
  setState({ crews: state.crews.filter((item) => item.id !== crewId) }, "team");
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const { error } = await client()
      .from("crews")
      .delete()
      .eq("id", crewId)
      .eq("organization_id", orgId);
    if (error) throw error;
  }, [{ collection: "crews", id: crewId }], `Crew ${crew?.name || "this crew"}`, `crews:${crewId}`);
}

/**
 * Persist a job without relying on INSERT…ON CONFLICT for updates.
 * Tech RLS allows UPDATE on assigned jobs but not INSERT — upsert would fail.
 */
function mergeVisitPhotos(
  office: Job["beforePhotos"],
  tech: Job["beforePhotos"],
): Job["beforePhotos"] {
  const seen = new Set((office || []).map((photo) => photo.id));
  const extra = (tech || []).filter((photo) => !seen.has(photo.id));
  return [...(office || []), ...extra];
}

function visitWorkChanged(before: Job, after: Job): boolean {
  return (
    before.updatedAt !== after.updatedAt ||
    before.visitNotes !== after.visitNotes ||
    before.status !== after.status ||
    (before.beforePhotos || []).length !== (after.beforePhotos || []).length ||
    (before.afterPhotos || []).length !== (after.afterPhotos || []).length
  );
}

function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

let visitOfflineSyncStarted = false;
let visitOfflineBootedFromCache = false;
let visitOfflineNeedsReload = false;
let visitOfflineSyncTail = Promise.resolve();
let visitOfflineSyncRunning = false;
let visitOfflineReconnectTimer: ReturnType<typeof setInterval> | null = null;
let visitOfflineReconnectInFlight = false;
let visitOfflineVisibilityHandler: (() => void) | null = null;

function enqueueVisitOfflineSync(task: () => Promise<void>) {
  const run = visitOfflineSyncTail.then(
    async () => {
      visitOfflineSyncRunning = true;
      try {
        await task();
      } finally {
        visitOfflineSyncRunning = false;
      }
    },
    async () => {
      visitOfflineSyncRunning = true;
      try {
        await task();
      } finally {
        visitOfflineSyncRunning = false;
      }
    },
  );
  visitOfflineSyncTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function restoreVisitPhotosIntoState() {
  const jobs = await restoreLocalVisitPhotos(state.jobs);
  const changed = jobs.some((job, index) => job !== state.jobs[index]);
  if (changed) setState({ jobs }, "jobs");
}

function stopVisitOfflineReconnectPoll() {
  if (visitOfflineReconnectTimer != null) {
    clearInterval(visitOfflineReconnectTimer);
    visitOfflineReconnectTimer = null;
  }
  if (visitOfflineVisibilityHandler && typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", visitOfflineVisibilityHandler);
    visitOfflineVisibilityHandler = null;
  }
}

function maybeReconnectSavedCopy() {
  if (!visitOfflineBootedFromCache) return;
  if (visitOfflineReconnectInFlight || visitOfflineSyncRunning) return;
  visitOfflineReconnectInFlight = true;
  void reconnectVisitOffline().finally(() => {
    visitOfflineReconnectInFlight = false;
    if (!visitOfflineBootedFromCache) stopVisitOfflineReconnectPoll();
  });
}

function startVisitOfflineReconnectPoll() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (visitOfflineReconnectTimer == null) {
    visitOfflineReconnectTimer = setInterval(() => {
      maybeReconnectSavedCopy();
    }, 20000);
    visitOfflineReconnectTimer.unref?.();
  }
  if (!visitOfflineVisibilityHandler) {
    visitOfflineVisibilityHandler = () => {
      if (document.visibilityState !== "visible") return;
      maybeReconnectSavedCopy();
    };
    document.addEventListener("visibilitychange", visitOfflineVisibilityHandler);
  }
}

function startVisitOfflineSync() {
  if (visitOfflineSyncStarted || typeof window === "undefined") return;
  visitOfflineSyncStarted = true;
  window.addEventListener("online", () => {
    void reconnectVisitOffline();
  });
  startVisitOfflineReconnectPoll();
}

async function reconnectVisitOffline() {
  return enqueueVisitOfflineSync(async () => {
    if (visitOfflineBootedFromCache || visitOfflineNeedsReload || !state.orgId) {
      visitOfflineNeedsReload = true;
      try {
        await ensureWorkspace();
      } catch {
        // Stay on the cached org and flush what this device still holds.
      }
      if (!visitOfflineBootedFromCache && typeof window !== "undefined") {
        await loadScreenData(window.location.pathname, window.location.search);
      }
    }
    await flushVisitOfflineQueueNow();
  });
}

async function flushVisitOfflineQueue() {
  if (visitOfflineSyncRunning) return flushVisitOfflineQueueNow();
  return enqueueVisitOfflineSync(flushVisitOfflineQueueNow);
}

async function flushVisitOfflineQueueNow() {
  if (!state.orgId || browserIsOffline()) return;
  const orgId = state.orgId;
  const pending = listPendingVisitJobs();
  for (const record of pending) {
    try {
      const uploaded = await uploadPendingVisitPhotos(record.job, orgId);
      const { data, error } = await client()
        .from(readTable("jobs", state.membershipRole))
        .select("*")
        .eq("id", uploaded.id)
        .eq("organization_id", orgId)
        .maybeSingle();
      if (error) throw error;
      if (data) {
        const serverRow = data as Record<string, unknown>;
        const serverStaff = await loadOneStaff(
          client(),
          "job_staff",
          "job_id",
          uploaded.id,
          orgId,
        );
        const server = jobFromRow(mergeJobStaff(serverRow, serverStaff));
        const officeCancelled = server.status === "cancelled";
        if (!record.startedFrom || officeCancelled) {
          if (visitOfflineConflict(record.baseUpdatedAt, uploaded, server) || officeCancelled) {
            const officeNote = [server.internalNotes, conflictNote(uploaded, server)]
              .filter((part) => part.trim())
              .join("\n\n");
            const flagged = {
              ...server,
              beforePhotos: mergeVisitPhotos(server.beforePhotos, uploaded.beforePhotos),
              afterPhotos: mergeVisitPhotos(server.afterPhotos, uploaded.afterPhotos),
              internalNotes: officeNote,
              updatedAt: new Date().toISOString(),
            };
            await persistJobRow(flagged, orgId);
            await clearUploadedPhotoCopies(record.job, flagged);
            const stored = (await showStoredVisit(record.job, orgId)) ?? flagged;
            markVisitJobConflict(
              stored,
              {
                officeUpdatedAt: server.updatedAt,
                officeVisitNotes: server.visitNotes,
                techVisitNotes: uploaded.visitNotes,
                techJob: uploaded,
              },
              stored.updatedAt,
            );
            continue;
          }
        } else {
          const merged = mergeOfflineVisitWork(record.startedFrom, uploaded, server);
          await persistJobRow(merged, orgId);
          await clearUploadedPhotoCopies(record.job, merged);
          settleVisitJob((await showStoredVisit(record.job, orgId)) ?? merged);
          continue;
        }
      }
      await persistJobRow(uploaded, orgId);
      await clearUploadedPhotoCopies(record.job, uploaded);
      settleVisitJob((await showStoredVisit(record.job, orgId)) ?? uploaded);
    } catch (error) {
      if (visitSaveRefused(error)) {
        keepRefusedVisit(record.job);
        continue;
      }
      rememberVisitJob(record.job, { pending: true });
      console.error("[proflow workspace] visit offline sync", error);
    }
  }
}

/** Show the row an offline sync left, so the next edit starts from its version. */
async function showStoredVisit(synced: Job, orgId: string): Promise<Job | null> {
  const stored = await reloadJobCopy(synced.id, orgId).catch(() => null);
  if (!stored) return null;
  rememberServerCopy("jobs", stored.id, versionOf(stored) ?? 1, jobSaveFields(stored, orgId));
  setState({
    jobs: state.jobs.map((job) =>
      job.id === synced.id
        ? keepPhoneVisitPhotos(job, keepNewerFields(job, synced, stored))
        : job,
    ),
  }, "jobs");
  return stored;
}

async function uploadPendingVisitPhotos(job: Job, orgId: string): Promise<Job> {
  const missing: string[] = [];
  async function uploadList(photos: Job["beforePhotos"], kind: "before" | "after") {
    const next = [];
    for (const photo of photos || []) {
      if (!isLocalVisitPhoto(photo)) {
        next.push(photo);
        continue;
      }
      const blob = await readVisitPhotoBlob(photo.id);
      if (!blob) {
        missing.push(photo.id);
        continue;
      }
      const ext = photo.label.split(".").pop() || "jpg";
      const path = `${orgId}/${job.id}/${kind}/${photo.id}.${ext}`;
      const { error } = await withVisitPhotoTimeout(
        client()
          .storage.from("visit-photos")
          .upload(path, blob, {
            upsert: true,
            contentType: blob.type || "image/jpeg",
          }),
      );
      if (error) throw error;
      const { data: signed } = await client()
        .storage.from("visit-photos")
        .createSignedUrl(path, 60 * 60 * 24 * 7);
      next.push({
        ...photo,
        path,
        url: signed?.signedUrl ?? null,
      });
    }
    return next;
  }

  const uploaded = {
    ...job,
    beforePhotos: await uploadList(job.beforePhotos, "before"),
    afterPhotos: await uploadList(job.afterPhotos, "after"),
  };
  return dropMissingVisitPhotos(uploaded, missing);
}

async function clearUploadedPhotoCopies(before: Job, after: Job) {
  const orgId = state.orgId;
  const stored = orgId ? await reloadJobCopy(after.id, orgId).catch(() => null) : null;
  if (!stored) return;
  const saved = new Set(
    [...(stored.beforePhotos || []), ...(stored.afterPhotos || [])]
      .filter((photo) => photo.path && !photo.path.startsWith("local:"))
      .map((photo) => photo.id),
  );
  for (const photo of [...(before.beforePhotos || []), ...(before.afterPhotos || [])]) {
    if (saved.has(photo.id) && (isLocalVisitPhoto(photo) || visitPhotoCopies.has(photo.id))) {
      await deleteVisitPhotoBlob(photo.id);
      visitPhotoCopies.delete(photo.id);
    }
  }
}

async function persistJobRow(job: Job, orgId: string) {
  return withVisitJobSave(job.id, () => persistJobRowNow(job, orgId));
}

async function persistJobRowNow(job: Job, orgId: string) {
  const sb = client();
  const current = state.jobs.find((item) => item.id === job.id);
  const stored = await reloadJobCopy(job.id, orgId).catch(() => null);
  const withPhotos = stored
    ? {
        ...job,
        beforePhotos: dropPhotosAlreadyOnEarlierVisits(
          keepServerVisitPhotos(stored.beforePhotos, job.beforePhotos),
          job.visits,
          job.currentVisitIndex,
        ),
        afterPhotos: dropPhotosAlreadyOnEarlierVisits(
          keepServerVisitPhotos(stored.afterPhotos, job.afterPhotos),
          job.visits,
          job.currentVisitIndex,
        ),
      }
    : job;
  const saved = jobForServer(
    current
      ? { ...withPhotos, visits: keepSavedVisitStretches(current.visits, withPhotos.visits) }
      : withPhotos,
  );
  const row = jobToRow(saved, orgId);
  if (isFieldTech(state.membershipRole)) {
    // Saves the visit work only. Postgres prices any charge the tech added.
    const { error } = await sb.rpc("save_tech_visit", {
      p_org: orgId,
      p_job: techJobRow(row),
    });
    if (error) throw error;
    await updateJobStaff(sb, job, orgId);
    await rememberJobVersionAfterWrite(job, orgId);
    return;
  }
  const { data, error: updateError } = await sb
    .from("jobs")
    .update(row)
    .eq("id", job.id)
    .eq("organization_id", orgId)
    .select("id");
  if (updateError) throw updateError;
  if (!data || data.length === 0) {
    const { error: insertError } = await sb.from("jobs").insert(row);
    if (insertError) throw insertError;
  }
  await updateJobStaff(sb, job, orgId);
  await rememberJobVersionAfterWrite(job, orgId);
}

/** persistJobRow still writes without a version check. Remember the version it left. */
async function rememberJobVersionAfterWrite(job: Job, orgId: string) {
  const loaded = versionOf(job) ?? 1;
  const { data, error } = await client()
    .from(readTable("jobs", state.membershipRole))
    .select("version")
    .eq("id", job.id)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) throw error;
  const saved = Number((data as { version?: number } | null)?.version);
  // This write adds one. A higher version means the copy in this tab is old.
  if (Number.isFinite(saved) && saved === loaded + 1) {
    const fields = jobSaveFields(job, orgId);
    rememberTriedValues("jobs", job.id, fields);
    rememberOwnWrite("jobs", job.id, saved, fields);
  }
}

function jobSaveLabel(job: Job): string {
  return `Job ${job.title.trim() || "this job"}`;
}

/** The database adds a blank staff row with every job. Blank does not mean the notes saved. */
function jobStaffStillBlank(staff: Record<string, unknown> | null): boolean {
  if (!staff) return true;
  for (const key of ["internal_notes", "visit_notes", "diagnose_notes", "access_notes"]) {
    if (String(staff[key] ?? "").trim()) return false;
  }
  if (Array.isArray(staff.activity) && staff.activity.length > 0) return false;
  const custom = staff.custom_field_values;
  if (custom && typeof custom === "object" && Object.keys(custom).length > 0) return false;
  const slots = staff.visit_slot_notes;
  if (
    slots &&
    typeof slots === "object" &&
    Object.values(slots as Record<string, unknown>).some((value) => String(value ?? "").trim())
  ) {
    return false;
  }
  return true;
}

async function reloadJobCopy(jobId: string, orgId: string): Promise<Job | null> {
  const { data, error } = await client()
    .from(readTable("jobs", state.membershipRole))
    .select("*")
    .eq("id", jobId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const staff = await loadOneStaff(client(), "job_staff", "job_id", jobId, orgId);
  return jobFromRow(mergeJobStaff(data as Record<string, unknown>, staff));
}

/**
 * Save an existing job only when the database row is still at the version
 * this copy was loaded at. New jobs still go through persistJobRow.
 * The tech offline flush keeps calling persistJobRow directly.
 */
const JOB_STAFF_FIELDS = [
  "visit_notes",
  "internal_notes",
  "diagnose_notes",
  "access_notes",
  "activity",
  "custom_field_values",
] as const;

async function fetchJobFields(
  jobId: string,
  orgId: string,
): Promise<Record<string, unknown> | null> {
  const theirs = await reloadJobCopy(jobId, orgId);
  if (!theirs) return null;
  return { ...jobSaveFields(theirs, orgId), version: versionOf(theirs) ?? 1 };
}

async function writeJobPatch(
  job: Job,
  orgId: string,
  patch: Record<string, unknown>,
  expected: number,
): Promise<number | null> {
  return withVisitJobSave(job.id, () => writeJobPatchNow(job, orgId, patch, expected));
}

async function writeJobPatchNow(
  job: Job,
  orgId: string,
  patch: Record<string, unknown>,
  expected: number,
): Promise<number | null> {
  const theirs = await reloadJobCopy(job.id, orgId);
  if (!theirs || (versionOf(theirs) ?? 1) !== expected) return null;
  const staffPatch: Record<string, unknown> = {};
  const rowPatch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if ((JOB_STAFF_FIELDS as readonly string[]).includes(key)) staffPatch[key] = value;
    else rowPatch[key] = value;
  }
  if ("visits" in rowPatch) {
    rowPatch.visits = visitsWithoutNotes(rowPatch.visits);
  }
  if (isFieldTech(state.membershipRole)) {
    const merged = { ...jobToRow(jobForServer(theirs), orgId), ...rowPatch };
    const savedVisits = "visits" in rowPatch ? rowPatch.visits : theirs.visits;
    const savedVisit = currentVisitForPhotoSave(
      "current_visit_index" in rowPatch ? rowPatch.current_visit_index : theirs.currentVisitIndex,
      theirs.currentVisitIndex,
    );
    if (Array.isArray(merged.before_photos) || (theirs.beforePhotos || []).length) {
      merged.before_photos = dropPhotosAlreadyOnEarlierVisits(
        keepServerVisitPhotos(
          theirs.beforePhotos,
          (Array.isArray(merged.before_photos)
            ? merged.before_photos
            : theirs.beforePhotos) as Job["beforePhotos"],
        ),
        savedVisits,
        savedVisit,
      );
    }
    if (Array.isArray(merged.after_photos) || (theirs.afterPhotos || []).length) {
      merged.after_photos = dropPhotosAlreadyOnEarlierVisits(
        keepServerVisitPhotos(
          theirs.afterPhotos,
          (Array.isArray(merged.after_photos)
            ? merged.after_photos
            : theirs.afterPhotos) as Job["afterPhotos"],
        ),
        savedVisits,
        savedVisit,
      );
    }
    if ("visits" in merged) merged.visits = visitsWithoutNotes(merged.visits);
    const { error } = await client().rpc("save_tech_visit", {
      p_org: orgId,
      p_job: techJobRow(merged),
    });
    if (error) throw error;
  } else if (Object.keys(rowPatch).length) {
    const savedVisits = "visits" in rowPatch ? rowPatch.visits : theirs.visits;
    const savedVisit = currentVisitForPhotoSave(
      "current_visit_index" in rowPatch ? rowPatch.current_visit_index : theirs.currentVisitIndex,
      theirs.currentVisitIndex,
    );
    if (Array.isArray(rowPatch.before_photos)) {
      rowPatch.before_photos = dropPhotosAlreadyOnEarlierVisits(
        keepServerVisitPhotos(
          theirs.beforePhotos,
          rowPatch.before_photos as Job["beforePhotos"],
        ),
        savedVisits,
        savedVisit,
      );
    }
    if (Array.isArray(rowPatch.after_photos)) {
      rowPatch.after_photos = dropPhotosAlreadyOnEarlierVisits(
        keepServerVisitPhotos(
          theirs.afterPhotos,
          rowPatch.after_photos as Job["afterPhotos"],
        ),
        savedVisits,
        savedVisit,
      );
    }
    const { data, error } = await client()
      .from("jobs")
      .update(rowPatch)
      .eq("id", job.id)
      .eq("organization_id", orgId)
      .eq("version", expected)
      .select("version");
    if (error) throw error;
    if (!data || data.length === 0) return null;
  }
  const base = serverCopy("jobs", job.id, expected);
  if (base) {
    const serverStaff = jobSaveFields(theirs, orgId);
    for (const key of JOB_STAFF_FIELDS) {
      if (!(key in patch)) continue;
      if (key === "activity" || key === "custom_field_values") {
        const merge = key === "activity" ? mergeActivityEntries : mergeObjectFields;
        const merged = merge(base[key], patch[key], serverStaff[key]);
        if (!merged) return null;
        staffPatch[key] = merged;
        continue;
      }
      const serverValue = stable(serverStaff[key] ?? null);
      const baseValue = stable(base[key] ?? null);
      const mineValue = stable(patch[key] ?? null);
      if (serverValue !== baseValue && serverValue !== mineValue) return null;
    }
  }
  if (Object.keys(staffPatch).length || "visits" in patch) {
    const noteVisits = "visits" in patch ? patch.visits : null;
    const slotNotes = noteVisits
      ? { ...visitSlotNotesFrom(jobSaveFields(theirs, orgId).visits), ...visitSlotNotesFrom(noteVisits) }
      : null;
    await updateJobStaff(
      client(),
      {
        ...theirs,
        visits: slotNotes
          ? (theirs.visits ?? []).map((visit) => ({
              ...visit,
              notes: slotNotes[String(visit.index)] ?? visit.notes,
            }))
          : theirs.visits,
        visitNotes:
          typeof staffPatch.visit_notes === "string" ? staffPatch.visit_notes : theirs.visitNotes,
        internalNotes:
          typeof staffPatch.internal_notes === "string"
            ? staffPatch.internal_notes
            : theirs.internalNotes,
        diagnoseNotes:
          typeof staffPatch.diagnose_notes === "string"
            ? staffPatch.diagnose_notes
            : theirs.diagnoseNotes,
        accessNotes:
          typeof staffPatch.access_notes === "string" ? staffPatch.access_notes : theirs.accessNotes,
        activity: "activity" in staffPatch ? (staffPatch.activity as Job["activity"]) : theirs.activity,
        customFieldValues:
          "custom_field_values" in staffPatch
            ? (staffPatch.custom_field_values as Job["customFieldValues"])
            : theirs.customFieldValues,
      },
      orgId,
    );
  }
  const written = await reloadJobCopy(job.id, orgId);
  return versionOf(written) ?? expected + 1;
}

async function recordOnlineVisitConflict(job: Job, server: Job, orgId: string) {
  const officeNote = [server.internalNotes, conflictNote(job, server)]
    .filter((part) => part.trim())
    .join("\n\n");
  const flagged = {
    ...server,
    beforePhotos: mergeVisitPhotos(server.beforePhotos, job.beforePhotos),
    afterPhotos: mergeVisitPhotos(server.afterPhotos, job.afterPhotos),
    internalNotes: officeNote,
    updatedAt: new Date().toISOString(),
  };
  await persistJobRow(flagged, orgId);
  markVisitJobConflict(
    flagged,
    {
      officeUpdatedAt: server.updatedAt,
      officeVisitNotes: server.visitNotes,
      techVisitNotes: job.visitNotes,
      techJob: job,
    },
    flagged.updatedAt,
  );
  setState({
    jobs: state.jobs.map((item) => (item.id === job.id ? job : item)),
  }, "jobs");
}

async function saveJobIfCurrent(
  job: Job,
  previous: Job,
  orgId: string,
): Promise<boolean> {
  const current = state.jobs.find((item) => item.id === job.id);
  const saved = current
    ? { ...job, visits: keepSavedVisitStretches(current.visits, job.visits) }
    : job;
  const carried = versionOf(job) ?? versionOf(previous);
  if (carried == null) {
    setState({ saveNotice: staleSaveNotice(jobSaveLabel(job)) });
    return false;
  }
  let base = serverCopy("jobs", job.id, carried);
  if (!base) {
    const fresh = await fetchJobFields(job.id, orgId);
    if (fresh && Number(fresh.version) === carried) {
      rememberServerCopy("jobs", job.id, carried, fresh);
      base = fresh;
    }
  }
  if (!base) {
    setState({ saveNotice: staleSaveNotice(jobSaveLabel(job)) });
    return false;
  }
  const result = await saveVersionedFields({
    kind: "jobs",
    id: job.id,
    version: carried,
    base,
    next: jobSaveFields(saved, orgId),
    shown: jobSaveFields(job, orgId),
    screen: versionOf(previous) === carried ? jobSaveFields(previous, orgId) : undefined,
    write: (patch, expected) => writeJobPatch(saved, orgId, patch, expected),
    fetch: () => fetchJobFields(job.id, orgId),
  });
  if (result.status === "saved") {
    const theirs = await reloadJobCopy(job.id, orgId);
    const latest = state.jobs.find((item) => item.id === job.id);
    if (theirs) {
      setState({
        jobs: state.jobs.map((item) =>
          item.id === job.id
            ? keepPhoneVisitPhotos(latest, keepNewerFields(latest, saved, theirs))
            : item,
        ),
      }, "jobs");
    } else if (latest && (latest === job || versionOf(latest) === carried)) {
      setState({
        jobs: state.jobs.map((item) =>
          item.id === job.id ? withVersion(latest, result.version) : item,
        ),
      }, "jobs");
    }
    return true;
  }
  if (result.status === "deleted") {
    if (isFieldTech(state.membershipRole)) {
      rememberVisitJob(job, { pending: true });
      return false;
    }
    setState({
      jobs: state.jobs.filter((item) => item.id !== job.id),
      saveNotice: deletedSaveNotice(jobSaveLabel(job)),
    });
    return false;
  }
  if (isFieldTech(state.membershipRole)) {
    const theirs = await reloadJobCopy(job.id, orgId);
    if (theirs) await recordOnlineVisitConflict(saved, theirs, orgId);
    else rememberVisitJob(job, { pending: true });
    return false;
  }
  const theirs = await reloadJobCopy(job.id, orgId);
  setState({
    jobs: theirs
      ? state.jobs.map((item) => (item.id === job.id ? theirs : item))
      : state.jobs,
    saveNotice: staleSaveNotice(jobSaveLabel(job)),
  });
  return false;
}

/**
 * Await a single job write so a follow-up server action (e.g. service-report
 * send) reads the notes/photos that just landed in local state.
 */
export async function workspacePersistJobNow(job: Job) {
  if (!state.orgId) return;
  const previous = state.jobs.find((item) => item.id === job.id);
  if (previous && versionOf(job) != null) {
    await saveJobIfCurrent(job, previous, state.orgId);
    return;
  }
  await persistJobRow(job, state.orgId);
}

export function workspaceUpsertJob(job: Job) {
  const previous = state.jobs.find((item) => item.id === job.id);
  const jobs = [...state.jobs];
  const index = jobs.findIndex((item) => item.id === job.id);
  if (index >= 0) jobs[index] = job;
  else jobs.push(job);
  setState({ jobs }, "jobs");
  if (jobMarksCustomerActive(job) && job.customerId) {
    const customer = state.customers.find((item) => item.id === job.customerId);
    if (customer && !customer.hasJob) {
      workspaceMarkCustomerHasJob(customer.id);
    }
  }
  rememberVisitJob(job, {
    pending: true,
    baseUpdatedAt:
      readVisitOfflineRecord(job.id)?.baseUpdatedAt ??
      previous?.updatedAt ??
      job.updatedAt,
    startedFrom: readVisitOfflineRecord(job.id)?.startedFrom ?? previous,
  });
  if (!state.orgId) return;
  if (browserIsOffline() && visitOfflineCacheEnabled()) return;
  const orgId = state.orgId;
  queue(async () => {
    try {
      if (job.customerId) {
        const customer = state.customers.find((item) => item.id === job.customerId);
        if (customer && versionOf(customer) == null) {
          await persistCustomer(customer);
          const savedCustomer = state.customers.find((item) => item.id === job.customerId);
          if (!savedCustomer || versionOf(savedCustomer) == null) return;
        }
      }
      if (versionOf(job) != null) {
        const saved = await saveJobIfCurrent(job, previous ?? job, orgId);
        if (!saved) return;
      } else {
        const row = jobToRow(jobForServer(job), orgId);
        delete row.version;
        const retrying = jobsThisTabTriedToAdd.has(job.id);
        // A job this tab never tried to add belongs to whoever saved it first.
        if (!retrying) {
          jobsThisTabTriedToAdd.add(job.id);
          rememberPendingCreate("jobs", job.id, jobSaveFields(job, orgId));
          const { error } = await client().from("jobs").insert(row);
          if (error && isDuplicateWrite(error)) {
            jobsThisTabTriedToAdd.delete(job.id);
            clearPendingCreate("jobs", job.id);
            const theirs = await reloadJobCopy(job.id, orgId);
            if (theirs) {
              setState({
                jobs: state.jobs.map((item) => (item.id === job.id ? theirs : item)),
              }, "jobs");
              flushQuoteLinkAfterJob(job.id);
            }
            return;
          }
          if (error) throw error;
          const staff = await loadOneStaff(client(), "job_staff", "job_id", job.id, orgId);
          if (jobStaffStillBlank(staff)) await updateJobStaff(client(), job, orgId);
          // The create is not finished until the staff fields have saved.
          clearPendingCreate("jobs", job.id);
          rememberServerCopy("jobs", job.id, 1, { ...jobSaveFields(job, orgId), version: 1 });
          if (state.jobs.some((item) => item.id === job.id)) {
            setState({
              jobs: state.jobs.map((item) =>
                item.id === job.id ? withVersion(item, 1) : item,
              ),
            }, "jobs");
          }
        } else {
          if (!(await reloadJobCopy(job.id, orgId))) {
            const { error } = await client().from("jobs").insert(row);
            if (error && !isDuplicateWrite(error)) throw error;
          }
          const staff = await loadOneStaff(client(), "job_staff", "job_id", job.id, orgId);
          // A blank staff row is the one the database adds with the job, not a saved note.
          if (jobStaffStillBlank(staff)) await updateJobStaff(client(), job, orgId);
          const inserted = await insertOrAdopt({
            kind: "jobs",
            id: job.id,
            fields: jobSaveFields(job, orgId),
            insert: async () => {
              const { error } = await client().from("jobs").insert(row);
              return error;
            },
            fetch: () => fetchJobFields(job.id, orgId),
            write: (patch, expected) => writeJobPatch(job, orgId, patch, expected),
          });
          if (inserted.status !== "saved") return;
          if (state.jobs.some((item) => item.id === job.id)) {
            setState({
              jobs: state.jobs.map((item) =>
                item.id === job.id ? withVersion(item, inserted.version) : item,
              ),
            }, "jobs");
          }
        }
      }
      const latest = state.jobs.find((item) => item.id === job.id) ?? job;
      settleVisitJob(latest);
      flushQuoteLinkAfterJob(job.id);
    } catch (error) {
      if (visitSaveRefused(error)) {
        keepRefusedVisit(job);
        return;
      }
      rememberVisitJob(job, { pending: true });
      throw error;
    }
  }, [{ collection: "jobs", id: job.id }], jobSaveLabel(job), `jobs:${job.id}`);
}

export function workspaceReplaceJobs(jobs: Job[]) {
  const previousById = new Map(state.jobs.map((job) => [job.id, job]));
  setState({ jobs }, "jobs");
  const marked = markCustomersActiveFromJobs(state.customers, jobs);
  if (marked !== state.customers) setState({ customers: marked }, "customers");
  const shouldHold = !state.orgId || browserIsOffline();
  for (const job of jobs) {
    const previous = previousById.get(job.id);
    const changed =
      !previous || visitWorkChanged(previous, job);
    if (!changed) continue;
    if (visitOfflineCacheEnabled()) {
      rememberVisitJob(job, {
        pending: shouldHold || Boolean(state.orgId),
        baseUpdatedAt:
          readVisitOfflineRecord(job.id)?.baseUpdatedAt ??
          previous?.updatedAt ??
          job.updatedAt,
        startedFrom: readVisitOfflineRecord(job.id)?.startedFrom ?? previous,
      });
    }
  }
  if (!state.orgId) return;
  if (browserIsOffline() && visitOfflineCacheEnabled()) return;
  const orgId = state.orgId;
  const changedJobs = jobs.filter((job) => rowsChanged(previousById.get(job.id), job));
  if (!changedJobs.length) return;
  queue(async () => {
    for (const job of changedJobs) {
      try {
        const previous = previousById.get(job.id);
        if (previous) {
          const saved = await saveJobIfCurrent(job, previous, orgId);
          if (!saved) continue;
        } else {
          await persistJobRow(job, orgId);
        }
        const latest = state.jobs.find((item) => item.id === job.id) ?? job;
        settleVisitJob(latest);
      } catch (error) {
        if (visitSaveRefused(error)) {
          keepRefusedVisit(job);
          continue;
        }
        rememberVisitJob(job, { pending: true });
        throw error;
      }
    }
  }, changedJobs.map((job) => ({ collection: "jobs" as const, id: job.id })), changedJobs.map(jobSaveLabel).join(", "), `jobs:${changedJobs.map((job) => job.id).join(",")}`);
}

/** Wait for queued writes, then check that the stored job has this status. */
export async function workspaceJobStatusSaved(jobId: string, status: Job["status"]): Promise<boolean> {
  await workspaceWritesSettled();
  const orgId = state.orgId;
  if (!orgId) return state.jobs.find((item) => item.id === jobId)?.status === status;
  const { data, error } = await client()
    .from(readTable("jobs", state.membershipRole))
    .select("status")
    .eq("id", jobId)
    .eq("organization_id", orgId)
    .maybeSingle();
  return !error && (data as { status?: string } | null)?.status === status;
}

function jobHasRecordsNotice(job: Job | undefined): string {
  const name = job?.title.trim() || "This job";
  return `${name} wasn't deleted because it has invoices, hours, receipts or parts. You can cancel it instead.`;
}

export function workspaceDeleteJob(jobId: string) {
  const job = state.jobs.find((item) => item.id === jobId);
  setState({ jobs: state.jobs.filter((item) => item.id !== jobId) }, "jobs");
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const { error } = await client()
      .from("jobs")
      .delete()
      .eq("id", jobId)
      .eq("organization_id", orgId);
    if (error) {
      if (error.message === "job_has_records") {
        const theirs = await reloadJobCopy(jobId, orgId);
        if (theirs && !state.jobs.some((item) => item.id === jobId)) {
          setState({ jobs: [...state.jobs, theirs] }, "jobs");
        }
        setState({ saveNotice: jobHasRecordsNotice(job) });
        return;
      }
      throw error;
    }
    forgetRecord("jobs", jobId);
  }, [{ collection: "jobs", id: jobId }], job ? jobSaveLabel(job) : "Job", `jobs:${jobId}`);
}

/** Delete a job and keep it on screen unless the delete went through. */
export async function workspaceDeleteJobChecked(jobId: string, hasRecords = false): Promise<boolean> {
  const job = state.jobs.find((item) => item.id === jobId);
  if (!job) return false;
  const orgId = state.orgId;
  if (!orgId) {
    if (hasRecords) {
      setState({ saveNotice: jobHasRecordsNotice(job) });
      return false;
    }
    workspaceDeleteJob(jobId);
    return true;
  }
  await workspaceWritesSettled();
  const { data, error } = await client()
    .from("jobs")
    .delete()
    .eq("id", jobId)
    .eq("organization_id", orgId)
    .select("id");
  if (error?.message === "job_has_records") {
    setState({ saveNotice: jobHasRecordsNotice(job) });
    return false;
  }
  if (error || !data?.length) {
    setState({ saveNotice: `${job.title.trim() || "This job"} wasn't deleted. Try again.` });
    return false;
  }
  forgetRecord("jobs", jobId);
  setState({ jobs: state.jobs.filter((item) => item.id !== jobId) }, "jobs");
  return true;
}

/** Numbers given to new quotes whose first number was taken, so an older copy keeps them. */
const renumberedQuotes = new Map<string, number>();

const APPROVED_QUOTE_FIELDS = ["services", "tax_rate_bps", "deposit_cents", "title"];

/** A copy loaded before the quote was approved can't change what was approved. */
function reconcileQuotePatch(
  base: Record<string, unknown>,
  next: Record<string, unknown>,
  server: Record<string, unknown>,
  changed: Record<string, unknown>,
): Record<string, unknown> | null {
  const patch = reconcileChangedFields(base, next, server, changed);
  if (
    patch &&
    server.status === "accepted" &&
    base.status !== "accepted" &&
    APPROVED_QUOTE_FIELDS.some((field) => field in patch) &&
    !onlyOwnVersionsSince("quotes", String(server.id), Number(base.version), Number(server.version))
  ) {
    return null;
  }
  return patch;
}

export function workspaceUpsertQuote(quote: Quote) {
  const renumbered = renumberedQuotes.get(quote.id);
  if (renumbered != null && quote.number !== renumbered) quote = { ...quote, number: renumbered };
  const previousQuote = state.quotes.find((item) => item.id === quote.id);
  const quotes = [...state.quotes];
  const index = quotes.findIndex((item) => item.id === quote.id);
  if (index >= 0) quotes[index] = quote;
  else quotes.unshift(quote);
  setState({ quotes }, "quotes");
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const row = quoteToRow(quote, orgId);
    delete row.version;
    row.number = renumberedQuotes.get(quote.id) ?? row.number;
    let label = `Quote #${row.number}`;
    const screen =
      previousQuote && versionOf(previousQuote) === versionOf(quote)
        ? quoteToRow(previousQuote, orgId)
        : undefined;
    const fetchQuote = async () => {
      const { data, error } = await client()
        .from(readTable("quotes", state.membershipRole))
        .select("*")
        .eq("id", quote.id)
        .eq("organization_id", orgId)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const loaded = quoteFromRow(data as Record<string, unknown>);
      return { ...quoteToRow(loaded, orgId), version: versionOf(loaded) ?? 1 };
    };
    const writeQuote = async (patch: Record<string, unknown>, expected: number) => {
      const { data, error } = await client()
        .from("quotes")
        .update(patch)
        .eq("id", quote.id)
        .eq("organization_id", orgId)
        .eq("version", expected)
        .select("version");
      if (error) throw error;
      if (!data || data.length === 0) return null;
      return Number((data[0] as { version?: number }).version ?? expected + 1);
    };
    const version = versionOf(quote);
    const staffEdit = {
      kind: "quote_staff" as const,
      id: quote.id,
      version: quote.staffVersion ?? previousQuote?.staffVersion,
      next: quoteStaffFields(quote),
      screen:
        previousQuote && previousQuote.staffVersion === quote.staffVersion
          ? quoteStaffFields(previousQuote)
          : undefined,
    };
    let result: VersionedSaveResult;
    try {
      if (version == null) {
        result = await insertOrAdopt({
          kind: "quotes",
          id: quote.id,
          fields: row,
          screen,
          reconcile: reconcileQuotePatch,
          insert: async () => {
            let { error } = await client().from("quotes").insert(row);
            for (let attempt = 0; isDuplicateWrite(error); attempt += 1) {
              if (await fetchQuote()) return error;
              if (attempt === SAVE_RETRY_LIMIT) throw error;
              const { data, error: readError } = await client()
                .from(readTable("quotes", state.membershipRole))
                .select("number")
                .eq("organization_id", orgId)
                .order("number", { ascending: false })
                .limit(1)
                .maybeSingle();
              if (readError) throw readError;
              const next = Number((data as { number?: number } | null)?.number ?? row.number) + 1;
              renumberedQuotes.set(quote.id, next);
              row.number = next;
              label = `Quote #${next}`;
              const pending = pendingCreate("quotes", quote.id);
              if (pending) rememberPendingCreate("quotes", quote.id, { ...pending, number: next });
              setState({
                quotes: state.quotes.map((item) =>
                  item.id === quote.id ? { ...item, number: next } : item,
                ),
              }, "quotes");
              ({ error } = await client().from("quotes").insert(row));
            }
            return error;
          },
          fetch: fetchQuote,
          write: writeQuote,
        });
      } else {
        let base = serverCopy("quotes", quote.id, version);
        if (!base) {
          const fresh = await fetchQuote();
          if (fresh && Number(fresh.version ?? 1) === version) {
            rememberServerCopy("quotes", quote.id, version, fresh);
            base = fresh;
          }
        }
        if (!base) {
          setState({ saveNotice: staleSaveNotice(label) });
          return;
        }
        result = await saveVersionedFields({
          kind: "quotes",
          id: quote.id,
          version,
          base,
          next: row,
          screen,
          reconcile: reconcileQuotePatch,
          write: writeQuote,
          fetch: fetchQuote,
        });
      }
    } catch (error) {
      rememberUnsentEdit(staffEdit);
      throw error;
    }
    if (result.status === "saved") {
      const staffSaved = await saveStaffFields({
        ...staffEdit,
        table: "quote_staff",
        idColumn: "quote_id",
        orgId,
        fresh: version == null,
      });
      if (!staffSaved) {
        setState({ saveNotice: staleSaveNotice(label) });
        return;
      }
      const { data } = await client()
        .from(readTable("quotes", state.membershipRole))
        .select("*")
        .eq("id", quote.id)
        .eq("organization_id", orgId)
        .maybeSingle();
      const staff = data
        ? await loadOneStaff(client(), "quote_staff", "quote_id", quote.id, orgId)
        : null;
      const current = state.quotes.find((item) => item.id === quote.id);
      setState({
        quotes: state.quotes.map((item) =>
          item.id === quote.id
            ? data
              ? keepNewerFields(
                  current,
                  quote,
                  quoteFromRow(mergeQuoteStaff(data as Record<string, unknown>, staff)),
                )
              : withVersion(item, result.version)
            : item,
        ),
      }, "quotes");
      return;
    }
    if (result.status === "deleted") {
      setState({
        quotes: state.quotes.filter((item) => item.id !== quote.id),
        saveNotice: deletedSaveNotice(label),
      });
      return;
    }
    const fresh = await fetchQuote();
    setState({
      quotes: fresh
        ? state.quotes.map((item) =>
            item.id === quote.id ? quoteFromRow(fresh) : item,
          )
        : state.quotes,
      saveNotice: staleSaveNotice(label),
    });
  }, [{ collection: "quotes", id: quote.id }], `Quote #${quote.number}`, `quotes:${quote.id}`);
}

/** Save the quote link only after this job has saved. */
export function workspaceLinkQuoteAfterJob(quote: Quote) {
  if (!quote.convertedJobId) return;
  if (!state.orgId) {
    workspaceUpsertQuote(quote);
    return;
  }
  const jobId = quote.convertedJobId;
  quoteLinksAfterJob.set(jobId, quote);
  const job = state.jobs.find((item) => item.id === jobId);
  if (job && versionOf(job) != null && !workspaceSaveFailed("jobs", jobId)) {
    quoteLinksAfterJob.delete(jobId);
    workspaceUpsertQuote(quote);
  }
}

function flushQuoteLinkAfterJob(jobId: string) {
  const quote = quoteLinksAfterJob.get(jobId);
  if (!quote) return;
  quoteLinksAfterJob.delete(jobId);
  workspaceUpsertQuote(quote);
}

/** Show a change the database already made to a quote without saving it again. */
export function workspaceShowQuote(quote: Quote) {
  const version = versionOf(quote);
  if (state.orgId && version != null) {
    rememberServerCopy("quotes", quote.id, version, quoteToRow(quote, state.orgId));
  }
  const staffVersion = quote.staffVersion;
  if (state.orgId && staffVersion != null) {
    rememberServerCopy("quote_staff", quote.id, staffVersion, quoteStaffFields(quote));
  }
  setState({
    quotes: state.quotes.some((item) => item.id === quote.id)
      ? state.quotes.map((item) => (item.id === quote.id ? quote : item))
      : [quote, ...state.quotes],
  }, "quotes");
}

/** Read one quote from the server and show it. Null when it can't be read. */
export async function workspaceReloadQuote(quoteId: string): Promise<Quote | null> {
  const orgId = state.orgId;
  if (!orgId) return null;
  const { data, error } = await client()
    .from(readTable("quotes", state.membershipRole))
    .select("*")
    .eq("id", quoteId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error || !data || state.orgId !== orgId) return null;
  const quote = quoteFromRow(data as Record<string, unknown>);
  workspaceShowQuote(quote);
  return quote;
}

export function workspaceDeleteQuote(quoteId: string) {
  const quote = state.quotes.find((item) => item.id === quoteId);
  setState(
    { quotes: state.quotes.filter((item) => item.id !== quoteId) },
    "quotes",
  );
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const { error } = await client()
      .from("quotes")
      .delete()
      .eq("id", quoteId)
      .eq("organization_id", orgId);
    if (error) throw error;
    forgetRecord("quotes", quoteId);
  }, [{ collection: "quotes", id: quoteId }], quote ? `Quote #${quote.number}` : "Quote", `quotes:${quoteId}`);
}

/** Saves per invoice run one after another (see workspaceUpsertInvoice). */
const invoiceSaveChains = new Map<string, Promise<void>>();
/**
 * Versions this tab's own saves moved each invoice through (old → new), so a
 * save made from a copy that predates our previous save isn't mistaken for
 * someone else's change.
 */
const ownInvoiceVersionSteps = new Map<string, Map<number, number>>();

function putInvoiceInState(invoice: Invoice) {
  const invoices = [...state.invoices];
  const index = invoices.findIndex((item) => item.id === invoice.id);
  if (index >= 0) invoices[index] = invoice;
  else invoices.unshift(invoice);
  setState({ invoices }, "invoices");
}

function formatNoticeNumber(invoice: Invoice): string {
  return `#${String(invoice.number).padStart(5, "0")}`;
}

/**
 * Show a change the database already made (e.g. by an RPC) without saving
 * it again. Live updates bring the authoritative row.
 */
export function workspaceShowInvoice(invoice: Invoice) {
  putInvoiceInState(invoice);
}

export function dismissSaveNotice() {
  setState({ saveNotice: null }, "notice");
}

/**
 * Save an invoice. A new invoice (not yet in state) is inserted. An existing
 * one is updated only if the database row is still at the version this copy
 * was loaded at: if someone else saved in between, nothing is overwritten —
 * their version is loaded and the office sees a notice.
 */
export function workspaceUpsertInvoice(invoice: Invoice) {
  const previous = state.invoices.find((item) => item.id === invoice.id);
  const baseVersion = invoice.version ?? previous?.version;
  putInvoiceInState(invoice);
  if (!state.orgId) return;
  const orgId = state.orgId;

  if (!previous || baseVersion == null) {
    queue(async () => {
      const { error } = await client()
        .from("invoices")
        .upsert(invoiceTableRow(invoice, orgId), { onConflict: "id" });
      if (error) throw error;
      await updateInvoiceStaff(client(), invoice, orgId);
    }, [{ collection: "invoices", id: invoice.id }], `Invoice ${formatNoticeNumber(invoice)}`, `invoices:${invoice.id}`);
    return;
  }

  const prior = invoiceSaveChains.get(invoice.id) ?? Promise.resolve();
  const run = prior.then(async () => {
    await saveInvoiceIfUnchanged(invoice, orgId, baseVersion);
  });
  const settled = run.catch((error) => {
    console.error("[proflow workspace]", error);
    setState({
      saveNotice: `Invoice ${formatNoticeNumber(invoice)} didn't save: ${error instanceof Error ? error.message : "save failed"}`,
    });
  });
  invoiceSaveChains.set(invoice.id, settled);
  void settled.then(() => {
    if (invoiceSaveChains.get(invoice.id) === settled) {
      invoiceSaveChains.delete(invoice.id);
    }
    localRowClock += 1;
    localRowTouched.set(rowKey("invoices", invoice.id), localRowClock);
  });
}

async function saveInvoiceIfUnchanged(
  invoice: Invoice,
  orgId: string,
  loadedVersion: number,
): Promise<Invoice | null> {
  // Follow our own earlier saves forward from the version this copy had.
  let expected = loadedVersion;
  const steps = ownInvoiceVersionSteps.get(invoice.id);
  while (steps?.has(expected)) expected = steps.get(expected)!;

  const row = invoiceTableRow(invoice, orgId);
  delete row.id;
  delete row.organization_id;
  delete row.created_at;
  // Work lines and the retention recalc commit together. A failed recalc
  // leaves the previous lines in place.
  const { data, error } = await client().rpc("save_invoice_with_retention", {
    p_id: invoice.id,
    p_expected_version: expected,
    p_patch: row,
    p_require_draft: false,
  });
  if (error) throw new Error(invoiceSaveErrorMessage(error.message));

  if (data && typeof data === "object") {
    await updateInvoiceStaff(client(), invoice, orgId);
    let saved = invoiceFromRow(
      mergeInvoiceStaff(data as Record<string, unknown>, {
        notes: invoice.notes,
        activity: invoice.activity,
        qbo_push_error: invoice.qboPushError ?? null,
        reminders_paused_reason: invoice.remindersPausedReason ?? null,
      }),
    );
    const map = steps ?? new Map<number, number>();
    map.set(expected, saved.version ?? expected + 1);
    ownInvoiceVersionSteps.set(invoice.id, map);
    // The edit changed something QuickBooks has: send it there now, inside
    // this save chain, so the next save starts from the version the push
    // left (the push only writes its own qbo_* columns).
    if (saved.qboPushState === "pending") {
      const pushed = await pushInvoiceOnServer(invoice.id, false);
      if (pushed?.invoice?.version && saved.version) {
        map.set(saved.version, pushed.invoice.version);
        saved = pushed.invoice;
      }
    }
    const current = state.invoices.find((item) => item.id === invoice.id);
    // A newer local edit still waiting in the chain stays on screen; its own
    // save will bring the row up to date.
    if (!current || current === invoice) putInvoiceInState(saved);
    return saved;
  }

  // Nothing updated: either someone else saved first, or RLS blocked it.
  const { data: fresh, error: freshError } = await client()
    .from("invoices")
    .select("*")
    .eq("id", invoice.id)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (freshError) throw freshError;
  if (!fresh) {
    setState({
      invoices: state.invoices.filter((item) => item.id !== invoice.id),
      saveNotice: `Invoice ${formatNoticeNumber(invoice)} was deleted by someone else — your change wasn't saved.`,
    });
    return null;
  }
  const theirStaff = await loadOneStaff(
    client(),
    "invoice_staff",
    "invoice_id",
    invoice.id,
    orgId,
  );
  const theirs = invoiceFromRow(
    mergeInvoiceStaff(fresh as Record<string, unknown>, theirStaff),
  );
  putInvoiceInState(theirs);
  setState({
    saveNotice:
      theirs.version === expected
        ? `You don't have permission to change invoice ${formatNoticeNumber(invoice)} — it wasn't saved.`
        : `Invoice ${formatNoticeNumber(invoice)} was changed by someone else, so your change wasn't saved. Their version is showing now — redo your change if it's still needed.`,
  });
  return null;
}

export type InvoiceVoidResult = { ok: true } | { ok: false; reason: string };

/**
 * Void an invoice only after the save succeeds. The previous invoice stays
 * on screen until then, and a failed save puts that invoice back.
 */
export async function workspaceVoidInvoice(invoice: Invoice): Promise<InvoiceVoidResult> {
  const previous = state.invoices.find((item) => item.id === invoice.id);
  const baseVersion = invoice.version ?? previous?.version;

  if (!state.orgId) {
    putInvoiceInState(invoice);
    return { ok: true };
  }
  const orgId = state.orgId;

  if (!previous || baseVersion == null) {
    try {
      const { error } = await client()
        .from("invoices")
        .upsert(invoiceTableRow(invoice, orgId), { onConflict: "id" });
      if (error) throw error;
      await updateInvoiceStaff(client(), invoice, orgId);
      putInvoiceInState(invoice);
      return { ok: true };
    } catch (error) {
      if (previous) putInvoiceInState(previous);
      const reason = error instanceof Error ? error.message : "save failed";
      setState({
        saveNotice: `Invoice ${formatNoticeNumber(invoice)} didn't save: ${reason}`,
      });
      return { ok: false, reason };
    }
  }

  const prior = invoiceSaveChains.get(invoice.id) ?? Promise.resolve();
  const run = prior.then(() => saveInvoiceIfUnchanged(invoice, orgId, baseVersion));
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  invoiceSaveChains.set(invoice.id, settled);
  void settled.then(() => {
    if (invoiceSaveChains.get(invoice.id) === settled) {
      invoiceSaveChains.delete(invoice.id);
    }
  });

  try {
    const saved = await run;
    if (!saved || saved.status !== "void") {
      return { ok: false, reason: "save failed" };
    }
    const current = state.invoices.find((item) => item.id === invoice.id);
    // The void was not shown before the save, so the row on screen is still
    // the previous invoice. Show the saved void now.
    if (!current || current === previous || current === invoice) {
      putInvoiceInState(saved);
    }
    return { ok: true };
  } catch (error) {
    console.error("[proflow workspace]", error);
    if (previous) putInvoiceInState(previous);
    const reason = error instanceof Error ? error.message : "save failed";
    setState({
      saveNotice: `Invoice ${formatNoticeNumber(invoice)} didn't save: ${reason}`,
    });
    return { ok: false, reason };
  }
}

type PushResponse = {
  ok: boolean;
  outcome: string;
  message: string;
  invoice: Invoice | null;
};

async function pushInvoiceOnServer(invoiceId: string, retry: boolean): Promise<PushResponse | null> {
  try {
    const response = await fetch(`/api/invoices/${encodeURIComponent(invoiceId)}/quickbooks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ retry }),
    });
    return (await response.json()) as PushResponse;
  } catch {
    // Offline: it stays pending and the scheduled sync sends it.
    return null;
  }
}

/**
 * Retry sending an invoice to QuickBooks (after a failed push, or to send
 * JobsFlow's version over one changed in QuickBooks). Waits for any save of
 * the same invoice still in flight.
 */
export async function workspaceRetryQuickBooksPush(
  invoiceId: string,
): Promise<{ ok: boolean; message: string }> {
  setInvoiceQuickBooksSending(invoiceId, true);
  try {
    const prior = invoiceSaveChains.get(invoiceId) ?? Promise.resolve();
    const run = prior.then(async () => {
      const pushed = await pushInvoiceOnServer(invoiceId, true);
      if (!pushed) return { ok: false, message: "Couldn't reach the server — try again" };
      if (pushed.invoice) applyPushedInvoice(invoiceId, pushed.invoice);
      // Payments follow a successful invoice retry. A payment problem stays on
      // the payment; it does not make this invoice retry look failed.
      if (pushed.ok) await sendInvoicePaymentsToQuickBooks(invoiceId);
      return { ok: pushed.ok, message: pushed.message };
    });
    const settled = run.catch(() => null);
    const link = settled.then(() => undefined);
    invoiceSaveChains.set(invoiceId, link);
    const result = await settled;
    if (invoiceSaveChains.get(invoiceId) === link) invoiceSaveChains.delete(invoiceId);
    if (!result) return { ok: false, message: "Couldn't reach the server — try again" };
    return { ok: result.ok, message: result.message };
  } finally {
    setInvoiceQuickBooksSending(invoiceId, false);
  }
}

export type WorkspaceCreateInvoiceResult =
  | { ok: true; invoice: Invoice; created: boolean }
  | { ok: false; reason: string };

/**
 * Create an invoice in the database (create_invoice RPC: the server assigns
 * the number and returns the job's existing live invoice instead of a second
 * one). Awaited — the returned row, not the browser's copy, goes into state.
 * Local/demo mode (no org) keeps the old in-browser path.
 */
export async function workspaceCreateInvoice(
  invoice: Invoice,
): Promise<WorkspaceCreateInvoiceResult> {
  if (!state.orgId) {
    workspaceUpsertInvoice(invoice);
    return { ok: true, invoice, created: true };
  }
  const { data, error } = await client().rpc("create_invoice", {
    p_invoice: {
      ...invoiceToRow(invoice, state.orgId),
      ...(invoice.visitIndex ? { visit_index: invoice.visitIndex } : {}),
      ...(invoice.billedJobItems ? { billed_job_items: invoice.billedJobItems } : {}),
    },
  });
  if (error) return { ok: false, reason: error.message };
  const payload = data as { invoice?: Record<string, unknown>; created?: boolean };
  if (!payload?.invoice) return { ok: false, reason: "Invoice wasn't saved" };
  const saved = invoiceFromRow(payload.invoice);
  const invoices = [...state.invoices];
  const index = invoices.findIndex((item) => item.id === saved.id);
  if (index >= 0) invoices[index] = saved;
  else invoices.unshift(saved);
  setState({ invoices }, "invoices");
  return { ok: true, invoice: saved, created: Boolean(payload.created) };
}

/**
 * Every invoice on a job, read fresh so one made elsewhere is not missed.
 * Includes parts invoices, which carry the job in their id (partsInvoiceIdPrefix).
 */
export async function loadInvoicesForJob(jobId: string): Promise<Invoice[]> {
  const partsPrefix = partsInvoiceIdPrefix(jobId);
  if (!state.orgId) {
    return state.invoices.filter(
      (invoice) => invoice.jobId === jobId || invoice.id.startsWith(partsPrefix),
    );
  }
  await workspaceWritesSettled();
  const invoices = () =>
    client().from("invoices").select("*").eq("organization_id", state.orgId);
  const results = await Promise.all([
    invoices().eq("job_id", jobId),
    invoices().like("id", `${partsPrefix}%`),
  ]);
  const rows = results.flatMap(({ data, error }) => {
    if (error) throw new Error(error.message);
    return data ?? [];
  });
  return rows.map((row) => invoiceFromRow(row as Record<string, unknown>));
}

/** Load a job's invoices into the workspace. Throws when the load fails. */
export async function loadJobInvoicesIntoWorkspace(jobId: string): Promise<void> {
  const orgId = state.orgId;
  if (!orgId) return;
  await workspaceWritesSettled();
  const scope: DomainLoadScope = {
    ...emptyDomainScope(),
    invoices: { kind: "job", jobId },
  };
  const loadClock = await beginStoreLoad(scope);
  const domain = await loadDomain(orgId, scope);
  if (state.orgId !== orgId) throw new Error("Could not load this job's invoices.");
  applyLoadedDomain(
    domain,
    { key: "job-invoices", scope, replace: {}, invoicesComplete: false },
    scope,
    loadClock,
  );
}

async function reloadInvoicePayments(invoiceId: string) {
  const { data, error } = await client()
    .from("payments")
    .select("*")
    .eq("invoice_id", invoiceId);
  if (error) {
    console.error("[proflow workspace]", error);
    return;
  }
  setPaymentsForInvoice(
    invoiceId,
    (data ?? []).map((row) => paymentFromRow(row as Record<string, unknown>)),
  );
}

function setPaymentsForInvoice(invoiceId: string, payments: InvoicePayment[]) {
  setState(
    {
      payments: [
        ...state.payments.filter((payment) => payment.invoiceId !== invoiceId),
        ...payments,
      ],
    },
    "invoices",
  );
}

export type WorkspacePaymentResult =
  | { ok: true; invoice: Invoice }
  | { ok: false; reason: string };

/**
 * Record, edit or delete a payment. The database works out the invoice's
 * paid amount and status from its payments and returns the updated invoice
 * (its version moves on, so any older open copy can't save over it).
 */
async function runPaymentRpc(
  fn: "record_invoice_payment" | "update_invoice_payment" | "delete_invoice_payment",
  args: Record<string, unknown>,
): Promise<WorkspacePaymentResult> {
  if (!state.orgId) {
    return { ok: false, reason: "Sign in to your shop to record payments" };
  }
  const { data, error } = await client().rpc(fn, args);
  if (error) return { ok: false, reason: error.message || "Payment wasn't saved" };
  const payload = data as { invoice?: Record<string, unknown> } | null;
  if (!payload?.invoice) return { ok: false, reason: "Payment wasn't saved" };
  const invoice = invoiceFromRow(payload.invoice);
  const current = state.invoices.find((item) => item.id === invoice.id);
  if (!current || (invoice.version ?? 0) > (current.version ?? 0)) {
    putInvoiceInState(invoice);
  }
  await reloadInvoicePayments(invoice.id);
  // QuickBooks: send it now (not awaited — the office isn't kept waiting on
  // QuickBooks), then show the result. The scheduled sync is the backstop.
  // A fully paid invoice that never went out is created there first, so the
  // payments queued by that send can follow. A books failure never undoes
  // the payment.
  if (
    fn !== "delete_invoice_payment" &&
    shouldCreateInvoiceInQuickBooks(invoice)
  ) {
    void enqueueInvoiceQuickBooksSend(invoice.id);
  } else {
    void sendInvoicePaymentsToQuickBooks(invoice.id);
  }
  return { ok: true, invoice };
}

function shouldCreateInvoiceInQuickBooks(invoice: Invoice): boolean {
  return (
    state.quickBooksConnected &&
    invoice.status === "paid" &&
    invoice.qboPushState == null &&
    !invoice.id.startsWith("qb-inv-")
  );
}

function applyPushedInvoice(invoiceId: string, pushed: Invoice) {
  const before = state.invoices.find((item) => item.id === invoiceId)?.version;
  const after = pushed.version;
  if (before && after) {
    const map = ownInvoiceVersionSteps.get(invoiceId) ?? new Map<number, number>();
    map.set(before, after);
    ownInvoiceVersionSteps.set(invoiceId, map);
  }
  putInvoiceInState(pushed);
}

/**
 * Create the invoice in QuickBooks (retry false), keep the returned row and
 * version, then send any payments the queue trigger just marked pending.
 */
const quickBooksSendCounts = new Map<string, number>();

function setInvoiceQuickBooksSending(invoiceId: string, sending: boolean) {
  const next = sending
    ? (quickBooksSendCounts.get(invoiceId) ?? 0) + 1
    : (quickBooksSendCounts.get(invoiceId) ?? 1) - 1;
  if (next <= 0) quickBooksSendCounts.delete(invoiceId);
  else quickBooksSendCounts.set(invoiceId, next);
  const ids = [...quickBooksSendCounts.keys()];
  const current = state.quickBooksSendingInvoiceIds ?? [];
  if (ids.length === current.length && ids.every((id) => current.includes(id))) return;
  setState({ quickBooksSendingInvoiceIds: ids });
}

async function sendUnpushedInvoiceToQuickBooks(
  invoiceId: string,
): Promise<{ ok: boolean; message: string }> {
  const current = state.invoices.find((item) => item.id === invoiceId);
  // A send that finished while this one was queued already put the invoice
  // in the books. Do not create it again; only send payments still waiting.
  if (current && current.qboPushState != null) {
    await sendInvoicePaymentsToQuickBooks(invoiceId);
    return { ok: true, message: "Sent to QuickBooks" };
  }
  const pushed = await pushInvoiceOnServer(invoiceId, false);
  if (pushed?.invoice) applyPushedInvoice(invoiceId, pushed.invoice);
  await sendInvoicePaymentsToQuickBooks(invoiceId);
  if (!pushed) return { ok: false, message: "Couldn't reach the server — try again" };
  return { ok: pushed.ok, message: pushed.message };
}

function enqueueInvoiceQuickBooksSend(invoiceId: string): Promise<{ ok: boolean; message: string }> {
  setInvoiceQuickBooksSending(invoiceId, true);
  const prior = invoiceSaveChains.get(invoiceId) ?? Promise.resolve();
  const run = prior.then(() => sendUnpushedInvoiceToQuickBooks(invoiceId));
  const settled = run.catch(() => ({
    ok: false,
    message: "Couldn't send to QuickBooks",
  }));
  const link = settled.then(() => {
    setInvoiceQuickBooksSending(invoiceId, false);
  });
  invoiceSaveChains.set(invoiceId, link);
  void link.then(() => {
    if (invoiceSaveChains.get(invoiceId) === link) invoiceSaveChains.delete(invoiceId);
  });
  return settled;
}

/** Send an invoice that is not in QuickBooks yet, then its queued payments. */
export async function workspaceSendInvoiceToQuickBooks(
  invoiceId: string,
): Promise<{ ok: boolean; message: string }> {
  return enqueueInvoiceQuickBooksSend(invoiceId);
}

async function sendInvoicePaymentsToQuickBooks(
  invoiceId: string,
  retryPaymentId?: string,
): Promise<{ ok: boolean; message: string }> {
  type Reply = { ok?: boolean; error?: string; skipped?: string };
  let result = null as Reply | null;
  try {
    const response = await fetch(
      `/api/invoices/${encodeURIComponent(invoiceId)}/payments/quickbooks`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(retryPaymentId ? { retryPaymentId } : {}),
      },
    );
    result = (await response.json()) as Reply;
  } catch {
    // Offline: it stays queued and the scheduled sync sends it.
  }
  if (result?.skipped !== "nothing_queued") await reloadInvoicePayments(invoiceId);
  if (!result) return { ok: false, message: "Couldn't reach the server — try again" };
  return { ok: result.ok === true, message: result.error ?? "" };
}

/** Retry a payment QuickBooks refused. */
export async function workspaceRetryPaymentQuickBooksPush(
  invoiceId: string,
  paymentId: string,
): Promise<{ ok: boolean; message: string }> {
  return sendInvoicePaymentsToQuickBooks(invoiceId, paymentId);
}

/**
 * Reload customers, invoices and payments after a QuickBooks sync the server
 * wrote (the sync touches only those).
 */
export async function workspaceReloadAfterQuickBooksSync(): Promise<void> {
  if (!state.orgId) return;
  const scope: DomainLoadScope = {
    ...emptyDomainScope(),
    customers: { kind: "all" },
    sites: true,
    notes: true,
    agreements: true,
    invoices: { kind: "all" },
    creditMemos: true,
    payments: true,
  };
  const loadClock = await beginStoreLoad(scope);
  if (!state.orgId) return;
  const domain = await loadDomain(state.orgId, scope);
  applyLoadedDomain(
    domain,
    {
      key: "quickbooks-sync",
      scope,
      replace: {},
      invoicesComplete: true,
    },
    scope,
    loadClock,
  );
}

/** Put a credit memo a route returned into the store, so the screen updates before any reload. */
export function workspaceApplyCreditMemo(memo: CreditMemo): void {
  const exists = state.creditMemos.some((row) => row.id === memo.id);
  const creditMemos = exists
    ? state.creditMemos.map((row) => (row.id === memo.id ? memo : row))
    : [...state.creditMemos, memo];
  setState({
    creditMemos,
    invoices: invoicesWithAppliedCredits(state.invoices, creditMemos, state.quickBooksConnected),
  });
}

function paymentArgs(input: InvoicePaymentInput) {
  return {
    p_method: input.method,
    p_amount_cents: input.amountCents,
    p_received_on: input.receivedOn,
    p_reference: input.reference,
  };
}

export function workspaceRecordPayment(
  invoiceId: string,
  input: InvoicePaymentInput,
  paymentId: string,
): Promise<WorkspacePaymentResult> {
  return runPaymentRpc("record_invoice_payment", {
    p_invoice_id: invoiceId,
    p_payment_id: paymentId,
    ...paymentArgs(input),
  });
}

export function workspaceUpdatePayment(
  paymentId: string,
  input: InvoicePaymentInput,
): Promise<WorkspacePaymentResult> {
  return runPaymentRpc("update_invoice_payment", {
    p_payment_id: paymentId,
    ...paymentArgs(input),
  });
}

export function workspaceDeletePayment(
  paymentId: string,
): Promise<WorkspacePaymentResult> {
  return runPaymentRpc("delete_invoice_payment", { p_payment_id: paymentId });
}

export function workspaceDeleteInvoice(invoiceId: string) {
  const invoice = state.invoices.find((item) => item.id === invoiceId);
  setState(
    {
      invoices: state.invoices.filter((item) => item.id !== invoiceId),
    },
    "invoices",
  );
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const { error } = await client()
      .from("invoices")
      .delete()
      .eq("id", invoiceId)
      .eq("organization_id", orgId);
    if (error) throw error;
  }, [{ collection: "invoices", id: invoiceId }], invoice ? `Invoice ${formatNoticeNumber(invoice)}` : "Invoice", `invoices:${invoiceId}`);
}

export function workspaceUpsertAssessment(assessment: Assessment) {
  const assessments = [...state.assessments];
  const index = assessments.findIndex((item) => item.id === assessment.id);
  if (index >= 0) assessments[index] = assessment;
  else assessments.push(assessment);
  setState({ assessments }, "assessments");
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const { error } = await client()
      .from("assessments")
      .upsert(assessmentToRow(assessment, orgId), { onConflict: "id" });
    if (error) throw error;
  }, [{ collection: "assessments", id: assessment.id }], "Assessment", `assessments:${assessment.id}`);
}

export function workspaceUpsertRequest(request: ServiceRequest) {
  const previousRequest = state.requests.find((item) => item.id === request.id);
  const requests = [...state.requests];
  const index = requests.findIndex((item) => item.id === request.id);
  if (index >= 0) requests[index] = request;
  else requests.push(request);
  setState({ requests }, "requests");
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const label = `Request ${request.title.trim() || "this request"}`;
    const row = requestToRow(request, orgId);
    delete row.version;
    const screen =
      previousRequest && versionOf(previousRequest) === versionOf(request)
        ? requestToRow(previousRequest, orgId)
        : undefined;
    const fetchRequest = async () => {
      const { data, error } = await client()
        .from("requests")
        .select("*")
        .eq("id", request.id)
        .eq("organization_id", orgId)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const loaded = requestFromRow(data as Record<string, unknown>);
      const version = versionOf(loaded) ?? 1;
      const fields = { ...requestToRow(loaded, orgId), version };
      rememberServerCopy("requests", request.id, version, fields);
      return fields;
    };
    const writeRequest = async (patch: Record<string, unknown>, expected: number) => {
      const { data, error } = await client()
        .from("requests")
        .update(patch)
        .eq("id", request.id)
        .eq("organization_id", orgId)
        .eq("version", expected)
        .select("version");
      if (error) throw error;
      if (!data || data.length === 0) return null;
      return Number((data[0] as { version?: number }).version ?? expected + 1);
    };
    const version = versionOf(request);
    let result: VersionedSaveResult;
    if (version == null) {
      result = await insertOrAdopt({
        kind: "requests",
        id: request.id,
        fields: row,
        screen,
        insert: async () => {
          const { error } = await client().from("requests").insert(row);
          return error;
        },
        fetch: fetchRequest,
        write: writeRequest,
      });
    } else {
      const base = serverCopy("requests", request.id, version);
      if (!base) {
        setState({ saveNotice: staleSaveNotice(label) });
        return;
      }
      result = await saveVersionedFields({
        kind: "requests",
        id: request.id,
        version,
        base,
        next: row,
        screen,
        write: writeRequest,
        fetch: fetchRequest,
      });
    }
    if (result.status === "saved") {
      const fresh = await fetchRequest();
      const current = state.requests.find((item) => item.id === request.id);
      setState({
        requests: state.requests.map((item) =>
          item.id === request.id
            ? fresh
              ? showServerCopy(current, request, requestFromRow(fresh), result.version)
              : withVersion(item, result.version)
            : item,
        ),
      }, "requests");
      return;
    }
    if (result.status === "deleted") {
      setState({
        requests: state.requests.filter((item) => item.id !== request.id),
        saveNotice: deletedSaveNotice(label),
      });
      return;
    }
    const fresh = await fetchRequest();
    setState({
      requests: fresh
        ? state.requests.map((item) =>
            item.id === request.id ? requestFromRow(fresh) : item,
          )
        : state.requests,
      saveNotice: staleSaveNotice(label),
    });
  }, [{ collection: "requests", id: request.id }], `Request ${request.title.trim() || "this request"}`, `requests:${request.id}`);
}

export function workspaceDeleteRequest(requestId: string) {
  const request = state.requests.find((item) => item.id === requestId);
  setState(
    {
      requests: state.requests.filter((item) => item.id !== requestId),
    },
    "requests",
  );
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const { error } = await client()
      .from("requests")
      .delete()
      .eq("id", requestId)
      .eq("organization_id", orgId);
    if (error) throw error;
    forgetRecord("requests", requestId);
  }, [{ collection: "requests", id: requestId }], `Request ${request?.title.trim() || "this request"}`, `requests:${requestId}`);
}

export function workspaceDeleteAssessment(assessmentId: string) {
  setState(
    {
      assessments: state.assessments.filter(
        (assessment) => assessment.id !== assessmentId,
      ),
    },
    "assessments",
  );
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const { error } = await client()
      .from("assessments")
      .delete()
      .eq("id", assessmentId)
      .eq("organization_id", orgId);
    if (error) throw error;
  }, [{ collection: "assessments", id: assessmentId }], "Assessment", `assessments:${assessmentId}`);
}

async function fetchSettingsFields(orgId: string) {
  const { data, error } = await client()
    .from("organizations")
    .select("settings,version,name")
    .eq("id", orgId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    ...settingsFromJson(data.settings),
    businessName:
      (typeof settingsFromJson(data.settings).businessName === "string" &&
      settingsFromJson(data.settings).businessName.trim()
        ? settingsFromJson(data.settings).businessName
        : typeof data.name === "string" && data.name
          ? data.name
          : state.settings.businessName),
    version:
      typeof data.version === "number" && Number.isFinite(data.version)
        ? data.version
        : 1,
  } as unknown as Record<string, unknown>;
}

async function saveSettingsPatch(
  orgId: string,
  previous: WorkspaceSettings,
  next: WorkspaceSettings,
): Promise<"saved" | "stale" | "slug"> {
  const version = versionOf(next) ?? versionOf(previous);
  if (version == null) {
    setState({ saveNotice: staleSaveNotice("Settings") });
    return "stale";
  }
  const base = serverCopy("settings", orgId, version);
  if (!base) {
    setState({ saveNotice: staleSaveNotice("Settings") });
    return "stale";
  }
  let slug = false;
  const result = await saveVersionedFields({
    kind: "settings",
    id: orgId,
    version,
    base,
    next: next as unknown as Record<string, unknown>,
    screen:
      versionOf(previous) === version
        ? (previous as unknown as Record<string, unknown>)
        : undefined,
    write: async (patch, expected) => {
      const nameChanged = "businessName" in patch;
      const settingsPatch = { ...patch };
      const { data, error } = await client().rpc("save_organization_settings", {
        p_org: orgId,
        p_expected_version: expected,
        p_patch: settingsPatch,
        p_name: nameChanged ? next.businessName || state.orgName : null,
      });
      if (error) {
        if (contactFormSlugSaveError(error)) {
          slug = true;
          return null;
        }
        throw error;
      }
      const accepted = settingsSaveReply(data);
      return accepted ? accepted.version : null;
    },
    fetch: () => fetchSettingsFields(orgId),
  });
  if (slug) return "slug";
  if (result.status === "saved") {
    const savedSettings = {
      ...(result.fields as unknown as WorkspaceSettings),
      version: result.version,
    };
    rememberSettingsCopy(savedSettings);
    if (state.orgId === orgId) {
      const latest = state.settings;
      const merged = { ...savedSettings };
      for (const key of Object.keys(latest) as Array<keyof WorkspaceSettings>) {
        if (key === "version") continue;
        if (JSON.stringify(latest[key]) !== JSON.stringify(next[key])) {
          (merged as Record<string, unknown>)[key] = latest[key];
        }
      }
      setState({
        settings: { ...merged, version: result.version },
      }, "settings");
    }
    return "saved";
  }
  const theirs = await fetchSettingsFields(orgId);
  if (theirs) {
    rememberSettingsCopy(theirs as unknown as WorkspaceSettings);
    setState({
      settings: theirs as unknown as WorkspaceSettings,
      saveNotice: staleSaveNotice("Settings"),
    });
  } else {
    setState({ saveNotice: staleSaveNotice("Settings") });
  }
  return "stale";
}

export function workspaceSaveSettings(settings: WorkspaceSettings) {
  const previous = state.settings;
  setState({ settings }, "settings");
  if (!state.orgId) return;
  const orgId = state.orgId;
  queue(async () => {
    const result = await saveSettingsPatch(orgId, previous, settings);
    if (result !== "slug") return;
    // The refused write held the form address. Put that address back,
    // then save only the other fields that changed.
    const { data } = await client()
      .from("organizations")
      .select("settings,version")
      .eq("id", orgId)
      .maybeSingle();
    if (state.orgId !== orgId) return;
    const kept = data ? settingsFromJson(data.settings) : previous;
    const restored = {
      ...state.settings,
      contactFormEnabled: kept.contactFormEnabled,
      contactFormSlug: kept.contactFormSlug,
      version:
        typeof data?.version === "number" ? data.version : state.settings.version,
    };
    const slugError = CONTACT_FORM_SLUG_TAKEN;
    setState({ settings: restored, saveNotice: slugError }, "settings");
    const retry = await saveSettingsPatch(orgId, previous, restored);
    if (retry === "slug") {
      throw new Error(slugError);
    }
  }, [], "Settings", "settings");
}

export async function uploadVisitPhoto(input: {
  jobId: string;
  kind: "before" | "after";
  file: File;
}): Promise<{ id: string; label: string; createdAt: string; path: string; url: string | null }> {
  const id = `photo-${Math.random().toString(36).slice(2, 10)}`;
  const label = input.file.name || `${input.kind} photo`;
  const createdAt = new Date().toISOString();
  await saveVisitPhotoBlob(id, input.file);
  visitPhotoCopies.add(id);
  const stub = {
    id,
    label,
    createdAt,
    path: `local:${id}`,
    url: URL.createObjectURL(input.file),
  };
  if (state.orgId && !browserIsOffline()) {
    void startVisitPhotoUpload(input.jobId, input.kind, stub, input.file);
  }
  return stub;
}

function startVisitPhotoUpload(
  jobId: string,
  kind: "before" | "after",
  stub: { id: string; label: string; createdAt: string; path: string; url: string | null },
  file: File,
) {
  if (visitPhotoUploads.has(stub.id)) return;
  visitPhotoUploads.add(stub.id);
  void finishVisitPhotoUpload(jobId, kind, stub, file).finally(() => {
    visitPhotoUploads.delete(stub.id);
  });
}

/** Retry office photos that are still on the device after a failed upload. */
export function retryLocalVisitPhotoUploads(jobId: string) {
  if (!state.orgId || browserIsOffline() || isFieldTech(state.membershipRole)) return;
  const job = state.jobs.find((item) => item.id === jobId);
  if (!job) return;
  const photos = [
    ...(job.beforePhotos || []).map((photo) => ({ kind: "before" as const, photo })),
    ...(job.afterPhotos || []).map((photo) => ({ kind: "after" as const, photo })),
  ];
  for (const { kind, photo } of photos) {
    if (!photo.path?.startsWith("local:") || visitPhotoUploads.has(photo.id)) continue;
    visitPhotoUploads.add(photo.id);
    const stub = {
      id: photo.id,
      label: photo.label,
      createdAt: photo.createdAt,
      path: photo.path,
      url: photo.url ?? null,
    };
    void (async () => {
      try {
        const blob = await readVisitPhotoBlob(stub.id);
        if (!blob) return;
        const file = new File([blob], stub.label || `${kind}.jpg`, {
          type: blob.type || "image/jpeg",
        });
        await finishVisitPhotoUpload(jobId, kind, stub, file);
      } finally {
        visitPhotoUploads.delete(stub.id);
      }
    })();
  }
}

async function finishVisitPhotoUpload(
  jobId: string,
  kind: "before" | "after",
  stub: { id: string; label: string; createdAt: string; path: string; url: string | null },
  file: File,
) {
  const orgId = state.orgId;
  if (!orgId) return;
  for (let tries = 0; tries < 50; tries += 1) {
    const listed = state.jobs.find((job) => job.id === jobId);
    const photos = [...(listed?.beforePhotos || []), ...(listed?.afterPhotos || [])];
    if (photos.some((photo) => photo.id === stub.id)) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const ext = file.name.split(".").pop() || "jpg";
  const path = `${orgId}/${jobId}/${kind}/${stub.id}.${ext}`;
  try {
    await withVisitPhotoTimeout(
      (async () => {
        const { error } = await client().storage.from("visit-photos").upload(path, file, {
          upsert: true,
          contentType: file.type || "image/jpeg",
        });
        if (error) throw error;
      })(),
    );
    const { data: signed } = await client()
      .storage.from("visit-photos")
      .createSignedUrl(path, 60 * 60 * 24 * 7);
    const current = state.jobs.find((job) => job.id === jobId);
    if (!current) return;
    const uploaded = {
      ...stub,
      path,
      url: signed?.signedUrl ?? null,
    };
    const replace = (photos: Job["beforePhotos"]) =>
      (photos || []).map((photo) => (photo.id === stub.id ? uploaded : photo));
    const latest = state.jobs.find((job) => job.id === jobId) ?? current;
    const next = {
      ...latest,
      beforePhotos: replace(latest.beforePhotos),
      afterPhotos: replace(latest.afterPhotos),
    };
    setState(
      { jobs: state.jobs.map((job) => (job.id === jobId ? next : job)) },
      "jobs",
    );
    rememberVisitJob(next, { pending: true });
    await new Promise<void>((resolve, reject) => {
      queue(
        async () => {
          try {
            const stored = await reloadJobCopy(jobId, orgId);
            if (!stored) throw new Error("Save failed");
            const screen = state.jobs.find((job) => job.id === jobId) ?? next;
            let beforePhotos = replace(
              mergeVisitPhotos(stored.beforePhotos, screen.beforePhotos),
            );
            let afterPhotos = replace(
              mergeVisitPhotos(stored.afterPhotos, screen.afterPhotos),
            );
            const listed = [...(beforePhotos || []), ...(afterPhotos || [])].some(
              (photo) => photo.id === stub.id,
            );
            const onVisit = (stored.visits || []).some((visit) =>
              [...(visit.beforePhotos || []), ...(visit.afterPhotos || [])].some(
                (photo) => photo.id === stub.id,
              ),
            );
            if (!listed && !onVisit) {
              if (kind === "before") {
                beforePhotos = [...(beforePhotos || []), uploaded];
              } else {
                afterPhotos = [...(afterPhotos || []), uploaded];
              }
            }
            const photoOnly = {
              ...stored,
              beforePhotos,
              afterPhotos,
            };
            const savedOk = await saveJobIfCurrent(photoOnly, stored, orgId);
            const readback = await reloadJobCopy(jobId, orgId);
            if (
              readback &&
              [...(readback.beforePhotos || []), ...(readback.afterPhotos || [])].some(
                (photo) => photo.id === stub.id && photo.path && !photo.path.startsWith("local:"),
              )
            ) {
              await clearUploadedPhotoCopies(latest, readback);
            }
            const currentJob = state.jobs.find((job) => job.id === jobId) ?? photoOnly;
            if (!savedOk || visitSaveStillWaiting(currentJob)) {
              rememberVisitJob(currentJob, { pending: true });
            } else {
              settleVisitJob(currentJob);
            }
            resolve();
          } catch (error) {
            reject(error);
            throw error;
          }
        },
        [{ collection: "jobs", id: jobId }],
        jobSaveLabel(next),
        `jobs:${jobId}`,
      );
    });
  } catch {
    const current = state.jobs.find((job) => job.id === jobId);
    if (current) rememberVisitJob(current, { pending: true });
  }
}
