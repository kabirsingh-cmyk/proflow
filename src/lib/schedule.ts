/** Schedule / jobs — day board + week calendar for 5–30 tech crews. */

import {
  displayName,
  getCustomersSnapshot,
  siteLabel,
  type Customer,
  type Site,
} from "@/lib/customers";
import {
  getTeamSnapshot,
  type Crew,
  type TeamMember,
} from "@/lib/team";

export type JobStatus =
  | "scheduled"
  | "en_route"
  | "in_progress"
  | "done"
  | "cancelled";

export type JobPriority = "normal" | "high" | "urgent";

export type RecurrenceKind = "one_off" | "weekly" | "biweekly" | "monthly";

export type Job = {
  id: string;
  title: string;
  /** Service / work description shown on the board. */
  service: string;
  customerId: string | null;
  siteId: string | null;
  crewId: string | null;
  /** Primary assigned tech; optional when only a crew is set. */
  assigneeId: string | null;
  /** Calendar day in America/Los_Angeles — YYYY-MM-DD. */
  date: string;
  /** Local wall time HH:mm. */
  startTime: string;
  /** Estimated duration minutes. */
  durationMinutes: number;
  status: JobStatus;
  priority: JobPriority;
  recurrence: RecurrenceKind;
  /** Manual stop order within the day (lower = earlier). */
  sortOrder: number;
  /** Drive-time estimate minutes — stub for optimize later. */
  driveMinutes: number | null;
  notes: string;
  internalNotes: string;
  /** Access / arrival notes copied or overridden from site. */
  accessNotes: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ScheduleState = {
  jobs: Job[];
  updatedAt: string | null;
};

export type ScheduleView = "day" | "week";

export type ScheduleFilter =
  | "scheduled"
  | "en_route"
  | "in_progress"
  | "done"
  | "cancelled"
  | "unassigned"
  | "high_priority"
  | "overdue"
  | "residential"
  | "commercial";

export const SCHEDULE_STORAGE_KEY = "proflow.schedule.v1";
export const SCHEDULE_CHANGE_EVENT = "proflow-schedule-change";
export const SCHEDULE_TZ = "America/Los_Angeles";

export const STATUS_LABELS: Record<JobStatus, string> = {
  scheduled: "Scheduled",
  en_route: "En route",
  in_progress: "In progress",
  done: "Done",
  cancelled: "Cancelled",
};

export const PRIORITY_LABELS: Record<JobPriority, string> = {
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

export const RECURRENCE_LABELS: Record<RecurrenceKind, string> = {
  one_off: "One-off",
  weekly: "Weekly",
  biweekly: "Biweekly",
  monthly: "Monthly",
};

function id(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createJobId(): string {
  return id("job");
}

export function todayIsoDate(timeZone = SCHEDULE_TZ): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function startOfWeekIso(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dow = date.getUTCDay(); // 0 Sun
  const delta = dow === 0 ? -6 : 1 - dow; // Monday start
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function weekDates(isoDate: string): string[] {
  const start = startOfWeekIso(isoDate);
  return Array.from({ length: 7 }, (_, i) => addDaysIso(start, i));
}

export function formatDayHeading(isoDate: string): string {
  try {
    const [y, m, d] = isoDate.split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return isoDate;
  }
}

export function formatDayShort(isoDate: string): string {
  try {
    const [y, m, d] = isoDate.split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return isoDate;
  }
}

export function formatTime(hhmm: string): string {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return hhmm || "—";
  const [h, min] = hhmm.split(":").map(Number);
  const date = new Date(Date.UTC(2000, 0, 1, h, min));
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  }).format(date);
}

export function endTime(startTime: string, durationMinutes: number): string {
  if (!/^\d{2}:\d{2}$/.test(startTime)) return "";
  const [h, min] = startTime.split(":").map(Number);
  const total = h * 60 + min + Math.max(0, durationMinutes || 0);
  const eh = Math.floor(total / 60) % 24;
  const em = total % 60;
  return `${String(eh).padStart(2, "0")}:${String(em).padStart(2, "0")}`;
}

export function formatDuration(minutes: number): string {
  if (!minutes || minutes < 0) return "—";
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function mapsUrlForSite(site: Site | null | undefined): string | null {
  if (!site) return null;
  const q = [site.line1, site.line2, site.city, site.state, site.zip]
    .filter(Boolean)
    .join(", ");
  if (!q.trim()) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export function emptyJob(partial?: Partial<Job>): Job {
  const now = new Date().toISOString();
  return {
    id: createJobId(),
    title: "",
    service: "",
    customerId: null,
    siteId: null,
    crewId: null,
    assigneeId: null,
    date: todayIsoDate(),
    startTime: "09:00",
    durationMinutes: 60,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 100,
    driveMinutes: null,
    notes: "",
    internalNotes: "",
    accessNotes: "",
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

const seedAt = "2026-12-02T18:00:00.000Z";

function jobSeed(
  partial: Omit<Job, "createdAt" | "updatedAt" | "completedAt"> &
    Partial<Pick<Job, "createdAt" | "updatedAt" | "completedAt">>,
): Job {
  return {
    createdAt: seedAt,
    updatedAt: seedAt,
    completedAt: null,
    ...partial,
  };
}

/** Dense seed covering day board + week — linked to Customers + Team seeds. */
export const DEFAULT_JOBS: Job[] = [
  jobSeed({
    id: "job-chen-mow",
    title: "Weekly lawn + edge",
    service: "Lawn Care",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-north",
    assigneeId: "mem-jordan",
    date: "2026-12-02",
    startTime: "08:00",
    durationMinutes: 75,
    status: "en_route",
    priority: "normal",
    recurrence: "weekly",
    sortOrder: 10,
    driveMinutes: 18,
    notes: "Morning window preferred.",
    internalNotes: "Bring edger blade — last visit noted dull.",
    accessNotes: "Side-street parking. Friendly dog (Nori) in yard.",
  }),
  jobSeed({
    id: "job-ortiz-telegraph",
    title: "Lobby + corridor refresh",
    service: "Property Maintenance",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: "crew-bay",
    assigneeId: "mem-alex",
    date: "2026-12-02",
    startTime: "09:30",
    durationMinutes: 120,
    status: "scheduled",
    priority: "high",
    recurrence: "biweekly",
    sortOrder: 20,
    driveMinutes: 22,
    notes: "After-hours lobby code on file.",
    internalNotes: "Diego wants photo proof of lobby glass.",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-ortiz-broadway",
    title: "Retail frontage wash",
    service: "Exterior wash",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    crewId: "crew-bay",
    assigneeId: "mem-diego",
    date: "2026-12-02",
    startTime: "13:00",
    durationMinutes: 90,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 30,
    driveMinutes: 14,
    notes: "Frontage only — dock hours 7a–3p.",
    internalNotes: "",
    accessNotes: "Dock hours 7a–3p. Frontage work only.",
  }),
  jobSeed({
    id: "job-unassigned-estimate",
    title: "Exterior refresh estimate",
    service: "Assessment",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    crewId: null,
    assigneeId: null,
    date: "2026-12-02",
    startTime: "15:00",
    durationMinutes: 60,
    status: "scheduled",
    priority: "urgent",
    recurrence: "one_off",
    sortOrder: 40,
    driveMinutes: null,
    notes: "Came in through contact form. Flexible on day.",
    internalNotes: "Needs crew assign before tomorrow.",
    accessNotes: "Check in at facilities desk.",
  }),
  jobSeed({
    id: "job-chen-done",
    title: "Irrigation check",
    service: "Irrigation",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-north",
    assigneeId: "mem-priya",
    date: "2026-12-01",
    startTime: "10:00",
    durationMinutes: 45,
    status: "done",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: 16,
    notes: "Zone 3 skipped — valve stuck.",
    internalNotes: "Order replacement valve.",
    accessNotes: "Side-street parking. Friendly dog (Nori) in yard.",
    completedAt: "2026-12-01T19:20:00.000Z",
  }),
  jobSeed({
    id: "job-north-pm",
    title: "PM round — North yard",
    service: "Preventive maintenance",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: "crew-north",
    assigneeId: "mem-priya",
    date: "2026-12-03",
    startTime: "07:45",
    durationMinutes: 180,
    status: "scheduled",
    priority: "normal",
    recurrence: "monthly",
    sortOrder: 10,
    driveMinutes: 25,
    notes: "Full exterior walk + punch list.",
    internalNotes: "Pair with Jordan if HVAC callouts.",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-bay-clinic",
    title: "Menlo campus walkthrough",
    service: "Facilities walk",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    crewId: "crew-bay",
    assigneeId: "mem-sam",
    date: "2026-12-03",
    startTime: "11:00",
    durationMinutes: 90,
    status: "scheduled",
    priority: "high",
    recurrence: "one_off",
    sortOrder: 20,
    driveMinutes: 35,
    notes: "Scope exterior refresh quote.",
    internalNotes: "Bring ladder + moisture meter.",
    accessNotes: "Check in at facilities desk.",
  }),
  jobSeed({
    id: "job-swing-chen",
    title: "Evening trim touch-up",
    service: "Lawn Care",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-swing",
    assigneeId: "mem-riley",
    date: "2026-12-03",
    startTime: "16:30",
    durationMinutes: 45,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 30,
    driveMinutes: 20,
    notes: "Customer asked for hedge tidy before weekend.",
    internalNotes: "",
    accessNotes: "Side-street parking. Friendly dog (Nori) in yard.",
  }),
  jobSeed({
    id: "job-thu-ortiz",
    title: "Broadway spot clean",
    service: "Janitorial",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    crewId: "crew-bay",
    assigneeId: "mem-alex",
    date: "2026-12-04",
    startTime: "08:30",
    durationMinutes: 60,
    status: "scheduled",
    priority: "normal",
    recurrence: "weekly",
    sortOrder: 10,
    driveMinutes: 12,
    notes: "",
    internalNotes: "",
    accessNotes: "Dock hours 7a–3p. Frontage work only.",
  }),
  jobSeed({
    id: "job-fri-unassigned",
    title: "Emergency HVAC triage",
    service: "HVAC",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    crewId: null,
    assigneeId: "mem-jordan",
    date: "2026-12-05",
    startTime: "07:00",
    durationMinutes: 120,
    status: "scheduled",
    priority: "urgent",
    recurrence: "one_off",
    sortOrder: 10,
    driveMinutes: null,
    notes: "Rooftop unit alarm overnight.",
    internalNotes: "Needs Bay Facilities crew once on site.",
    accessNotes: "Lobby after 6pm — code 4421#",
  }),
  jobSeed({
    id: "job-cancelled-demo",
    title: "Cancelled window demo",
    service: "Window wash",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    crewId: "crew-swing",
    assigneeId: "mem-riley",
    date: "2026-12-02",
    startTime: "17:00",
    durationMinutes: 60,
    status: "cancelled",
    priority: "normal",
    recurrence: "one_off",
    sortOrder: 90,
    driveMinutes: 18,
    notes: "Customer rescheduled — keep for history.",
    internalNotes: "Do not invoice.",
    accessNotes: "",
  }),
];

const SERVER_SNAPSHOT: ScheduleState = {
  jobs: DEFAULT_JOBS,
  updatedAt: null,
};

let cachedRaw: string | null | undefined;
let cachedState: ScheduleState = SERVER_SNAPSHOT;

function migrateJob(raw: Record<string, unknown>): Job | null {
  if (typeof raw.id !== "string") return null;
  const status = (
    ["scheduled", "en_route", "in_progress", "done", "cancelled"] as const
  ).includes(raw.status as JobStatus)
    ? (raw.status as JobStatus)
    : "scheduled";
  const priority = (["normal", "high", "urgent"] as const).includes(
    raw.priority as JobPriority,
  )
    ? (raw.priority as JobPriority)
    : "normal";
  const recurrence = (
    ["one_off", "weekly", "biweekly", "monthly"] as const
  ).includes(raw.recurrence as RecurrenceKind)
    ? (raw.recurrence as RecurrenceKind)
    : "one_off";

  return {
    id: raw.id,
    title: typeof raw.title === "string" ? raw.title : "Untitled job",
    service: typeof raw.service === "string" ? raw.service : "",
    customerId: typeof raw.customerId === "string" ? raw.customerId : null,
    siteId: typeof raw.siteId === "string" ? raw.siteId : null,
    crewId: typeof raw.crewId === "string" ? raw.crewId : null,
    assigneeId: typeof raw.assigneeId === "string" ? raw.assigneeId : null,
    date:
      typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)
        ? raw.date
        : todayIsoDate(),
    startTime:
      typeof raw.startTime === "string" && /^\d{2}:\d{2}$/.test(raw.startTime)
        ? raw.startTime
        : "09:00",
    durationMinutes:
      typeof raw.durationMinutes === "number" && raw.durationMinutes > 0
        ? Math.round(raw.durationMinutes)
        : 60,
    status,
    priority,
    recurrence,
    sortOrder:
      typeof raw.sortOrder === "number" ? raw.sortOrder : 100,
    driveMinutes:
      typeof raw.driveMinutes === "number" ? raw.driveMinutes : null,
    notes: typeof raw.notes === "string" ? raw.notes : "",
    internalNotes: typeof raw.internalNotes === "string" ? raw.internalNotes : "",
    accessNotes: typeof raw.accessNotes === "string" ? raw.accessNotes : "",
    completedAt: typeof raw.completedAt === "string" ? raw.completedAt : null,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : seedAt,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : seedAt,
  };
}

function parseState(raw: string | null): ScheduleState {
  if (!raw) {
    return { jobs: DEFAULT_JOBS, updatedAt: null };
  }
  try {
    const parsed = JSON.parse(raw) as {
      jobs?: unknown[];
      updatedAt?: string | null;
    };
    const jobs = Array.isArray(parsed.jobs)
      ? parsed.jobs
          .map((item) =>
            item && typeof item === "object"
              ? migrateJob(item as Record<string, unknown>)
              : null,
          )
          .filter((job): job is Job => Boolean(job))
      : DEFAULT_JOBS;
    return {
      jobs: jobs.length ? jobs : DEFAULT_JOBS,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    };
  } catch {
    return { jobs: DEFAULT_JOBS, updatedAt: null };
  }
}

function readStorage(): ScheduleState {
  if (typeof window === "undefined") {
    return SERVER_SNAPSHOT;
  }
  const raw = window.localStorage.getItem(SCHEDULE_STORAGE_KEY);
  if (raw === cachedRaw && cachedRaw !== undefined) {
    return cachedState;
  }
  cachedRaw = raw;
  cachedState = parseState(raw);
  return cachedState;
}

function writeStorage(state: ScheduleState): ScheduleState {
  const next: ScheduleState = {
    jobs: state.jobs,
    updatedAt: new Date().toISOString(),
  };
  const raw = JSON.stringify(next);
  cachedRaw = raw;
  cachedState = next;
  if (typeof window !== "undefined") {
    window.localStorage.setItem(SCHEDULE_STORAGE_KEY, raw);
    window.dispatchEvent(new Event(SCHEDULE_CHANGE_EVENT));
  }
  return next;
}

export function getScheduleSnapshot(): ScheduleState {
  return readStorage();
}

export function getServerScheduleSnapshot(): ScheduleState {
  return SERVER_SNAPSHOT;
}

export function subscribeSchedule(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => {
    cachedRaw = undefined;
    onStoreChange();
  };
  window.addEventListener(SCHEDULE_CHANGE_EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(SCHEDULE_CHANGE_EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}

export function upsertJob(job: Job): ScheduleState {
  const state = readStorage();
  const now = new Date().toISOString();
  const nextJob: Job = { ...job, updatedAt: now };
  const exists = state.jobs.some((item) => item.id === job.id);
  const jobs = exists
    ? state.jobs.map((item) => (item.id === job.id ? nextJob : item))
    : [...state.jobs, nextJob];
  return writeStorage({ ...state, jobs });
}

export function deleteJob(jobId: string): ScheduleState {
  const state = readStorage();
  return writeStorage({
    ...state,
    jobs: state.jobs.filter((job) => job.id !== jobId),
  });
}

export function getJob(jobId: string): Job | undefined {
  return readStorage().jobs.find((job) => job.id === jobId);
}

export function setJobStatus(jobId: string, status: JobStatus): ScheduleState {
  const state = readStorage();
  const now = new Date().toISOString();
  const jobs = state.jobs.map((job) => {
    if (job.id !== jobId) return job;
    return {
      ...job,
      status,
      completedAt: status === "done" ? now : status === "cancelled" ? job.completedAt : null,
      updatedAt: now,
    };
  });
  return writeStorage({ ...state, jobs });
}

export function reorderJobsOnDay(
  date: string,
  orderedIds: string[],
): ScheduleState {
  const state = readStorage();
  const orderMap = new Map(orderedIds.map((jobId, index) => [jobId, (index + 1) * 10]));
  const now = new Date().toISOString();
  const jobs = state.jobs.map((job) => {
    if (job.date !== date || !orderMap.has(job.id)) return job;
    return {
      ...job,
      sortOrder: orderMap.get(job.id)!,
      updatedAt: now,
    };
  });
  return writeStorage({ ...state, jobs });
}

export function moveJobInDay(jobId: string, direction: -1 | 1): ScheduleState {
  const state = readStorage();
  const job = state.jobs.find((item) => item.id === jobId);
  if (!job) return state;
  const dayJobs = state.jobs
    .filter((item) => item.date === job.date && item.status !== "cancelled")
    .sort(compareJobs);
  const index = dayJobs.findIndex((item) => item.id === jobId);
  const swapWith = index + direction;
  if (index < 0 || swapWith < 0 || swapWith >= dayJobs.length) return state;
  const ids = dayJobs.map((item) => item.id);
  const tmp = ids[index];
  ids[index] = ids[swapWith];
  ids[swapWith] = tmp;
  return reorderJobsOnDay(job.date, ids);
}

export function compareJobs(a: Job, b: Job): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  if (a.startTime !== b.startTime) return a.startTime.localeCompare(b.startTime);
  return a.title.localeCompare(b.title);
}

export function isOverdue(job: Job, today = todayIsoDate()): boolean {
  if (job.status === "done" || job.status === "cancelled") return false;
  return job.date < today;
}

export function daySummary(jobs: Job[]) {
  const active = jobs.filter((job) => job.status !== "cancelled");
  return {
    total: active.length,
    scheduled: active.filter((job) => job.status === "scheduled").length,
    enRoute: active.filter((job) => job.status === "en_route").length,
    inProgress: active.filter((job) => job.status === "in_progress").length,
    done: active.filter((job) => job.status === "done").length,
    unassigned: active.filter((job) => !job.crewId && !job.assigneeId).length,
    highPriority: active.filter(
      (job) => job.priority === "high" || job.priority === "urgent",
    ).length,
  };
}

export function filterJobs(
  jobs: Job[],
  opts: {
    date?: string | null;
    dates?: string[] | null;
    query?: string;
    filters?: ScheduleFilter[];
    crewId?: string | null;
    assigneeId?: string | null;
    customers?: Customer[];
  },
): Job[] {
  const query = (opts.query || "").trim().toLowerCase();
  const filters = opts.filters || [];
  const customers = opts.customers || getCustomersSnapshot().customers;
  const customerById = new Map(customers.map((c) => [c.id, c]));

  let result = jobs.slice();

  if (opts.date) {
    result = result.filter((job) => job.date === opts.date);
  } else if (opts.dates?.length) {
    const set = new Set(opts.dates);
    result = result.filter((job) => set.has(job.date));
  }

  if (opts.crewId) {
    result = result.filter((job) => job.crewId === opts.crewId);
  }
  if (opts.assigneeId) {
    result = result.filter((job) => job.assigneeId === opts.assigneeId);
  }

  if (query) {
    result = result.filter((job) => {
      const customer = job.customerId
        ? customerById.get(job.customerId)
        : undefined;
      const site = customer?.sites.find((s) => s.id === job.siteId);
      const hay = [
        job.title,
        job.service,
        job.notes,
        job.internalNotes,
        customer ? displayName(customer) : "",
        site ? siteLabel(site) : "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(query);
    });
  }

  if (filters.length) {
    result = result.filter((job) => {
      const customer = job.customerId
        ? customerById.get(job.customerId)
        : undefined;
      return filters.every((filter) => {
        switch (filter) {
          case "scheduled":
          case "en_route":
          case "in_progress":
          case "done":
          case "cancelled":
            return job.status === filter;
          case "unassigned":
            return !job.crewId && !job.assigneeId;
          case "high_priority":
            return job.priority === "high" || job.priority === "urgent";
          case "overdue":
            return isOverdue(job);
          case "residential":
            return customer?.customerType === "residential";
          case "commercial":
            return customer?.customerType === "commercial";
          default:
            return true;
        }
      });
    });
  } else {
    // Default board hides cancelled unless explicitly filtered.
    result = result.filter((job) => job.status !== "cancelled");
  }

  return result.sort(compareJobs);
}

export function jobsByCrew(
  jobs: Job[],
  crews: Crew[],
): { crew: Crew | null; jobs: Job[] }[] {
  const byCrew = new Map<string | null, Job[]>();
  for (const job of jobs) {
    const key = job.crewId;
    const list = byCrew.get(key) || [];
    list.push(job);
    byCrew.set(key, list);
  }
  const columns: { crew: Crew | null; jobs: Job[] }[] = crews.map((crew) => ({
    crew,
    jobs: (byCrew.get(crew.id) || []).sort(compareJobs),
  }));
  const unassigned = (byCrew.get(null) || []).sort(compareJobs);
  if (unassigned.length) {
    columns.push({ crew: null, jobs: unassigned });
  }
  // Include orphan crew ids as unnamed columns
  for (const [crewId, list] of byCrew) {
    if (crewId && !crews.some((c) => c.id === crewId)) {
      columns.push({
        crew: {
          id: crewId,
          name: "Unknown crew",
          color: "#94a3b8",
          startLocation: "",
          endLocation: "",
          workStart: "08:00",
          workEnd: "17:00",
          workDays: [1, 2, 3, 4, 5],
          memberIds: [],
          createdAt: seedAt,
          updatedAt: seedAt,
        },
        jobs: list.sort(compareJobs),
      });
    }
  }
  return columns;
}

export function resolveJobLinks(
  job: Job,
  customers = getCustomersSnapshot().customers,
  team = getTeamSnapshot(),
): {
  customer: Customer | undefined;
  site: Site | undefined;
  crew: Crew | undefined;
  assignee: TeamMember | undefined;
} {
  const customer = job.customerId
    ? customers.find((c) => c.id === job.customerId)
    : undefined;
  const site = customer?.sites.find((s) => s.id === job.siteId);
  const crew = job.crewId
    ? team.crews.find((c) => c.id === job.crewId)
    : undefined;
  const assignee = job.assigneeId
    ? team.members.find((m) => m.id === job.assigneeId)
    : undefined;
  return { customer, site, crew, assignee };
}

export function nextSortOrderForDate(date: string, jobs?: Job[]): number {
  const list = (jobs || readStorage().jobs).filter((job) => job.date === date);
  if (!list.length) return 10;
  return Math.max(...list.map((job) => job.sortOrder)) + 10;
}

/** Place a job among same-day stops by start time (stable for ties). */
export function sortOrderForStartTime(
  date: string,
  startTime: string,
  excludeId?: string,
  jobs?: Job[],
): number {
  const list = (jobs || readStorage().jobs)
    .filter(
      (job) =>
        job.date === date &&
        job.status !== "cancelled" &&
        job.id !== excludeId,
    )
    .sort(compareJobs);
  if (!list.length) return 10;
  const earlier = list.filter((job) => job.startTime <= startTime);
  if (!earlier.length) return Math.max(5, list[0].sortOrder - 10);
  const later = list.find((job) => job.startTime > startTime);
  const prev = earlier[earlier.length - 1];
  if (!later) return prev.sortOrder + 10;
  if (later.sortOrder > prev.sortOrder + 1) {
    return Math.floor((prev.sortOrder + later.sortOrder) / 2);
  }
  return prev.sortOrder + 5;
}

export function statusTone(status: JobStatus): string {
  switch (status) {
    case "scheduled":
      return "tone-scheduled";
    case "en_route":
      return "tone-en-route";
    case "in_progress":
      return "tone-progress";
    case "done":
      return "tone-done";
    case "cancelled":
      return "tone-cancelled";
    default:
      return "";
  }
}

export function priorityTone(priority: JobPriority): string {
  if (priority === "urgent") return "prio-urgent";
  if (priority === "high") return "prio-high";
  return "prio-normal";
}
