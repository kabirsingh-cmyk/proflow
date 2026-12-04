import { DEMO_API_KEY, hashApiKey } from "@/lib/agent/crypto";
import type {
  AgentCrew,
  AgentJob,
  AgentJobStatus,
  AgentTech,
} from "@/lib/agent/types";

/** In-memory org used when Becca calls with the demo key (no Supabase RPC). */
export const DEMO_ORG = {
  id: "org-demo-becca",
  name: "Greenline Crew (demo)",
  slug: "simply-simp-demo",
};

const seedAt = "2026-12-04T16:00:00.000Z";

function job(
  partial: Omit<AgentJob, "updatedAt" | "onDemand" | "sortOrder" | "internalNotes"> &
    Partial<Pick<AgentJob, "updatedAt" | "onDemand" | "sortOrder" | "internalNotes">>,
): AgentJob {
  return {
    onDemand: false,
    sortOrder: 100,
    internalNotes: "",
    updatedAt: seedAt,
    ...partial,
  };
}

const INITIAL_JOBS: AgentJob[] = [
  job({
    id: "job-thu-broadway",
    title: "Broadway spot clean",
    service: "Janitorial",
    status: "en_route",
    priority: "normal",
    date: "2026-12-04",
    startTime: "08:30",
    durationMinutes: 60,
    crewId: "crew-bay",
    assigneeId: "mem-alex",
    address: "100 Broadway, Oakland, CA",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-2",
    sortOrder: 10,
    internalNotes: "Day-of board seed — already en route.",
  }),
  job({
    id: "job-thu-chen-mow",
    title: "Weekly lawn + edge",
    service: "Lawn Care",
    status: "scheduled",
    priority: "normal",
    date: "2026-12-04",
    startTime: "09:00",
    durationMinutes: 75,
    crewId: "crew-north",
    assigneeId: "mem-jordan",
    address: "412 Maple St, Oakland, CA",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    sortOrder: 20,
    internalNotes: "Day-of board — North crew.",
  }),
  job({
    id: "job-thu-pool-hvac",
    title: "Lobby HVAC triage",
    service: "HVAC",
    status: "scheduled",
    priority: "urgent",
    date: "2026-12-04",
    startTime: "10:30",
    durationMinutes: 90,
    crewId: null,
    assigneeId: null,
    address: "900 Market St, San Francisco, CA",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    sortOrder: 30,
    onDemand: true,
    internalNotes: "Day-of board unassigned seed.",
  }),
  job({
    id: "job-thu-solo-casey",
    title: "Thermostat swap",
    service: "HVAC",
    status: "scheduled",
    priority: "high",
    date: "2026-12-04",
    startTime: "11:00",
    durationMinutes: 45,
    crewId: null,
    assigneeId: "mem-casey",
    address: "88 Pier Ave, San Francisco, CA",
    customerId: "cus-chen",
    siteId: "site-chen-2",
    sortOrder: 35,
    internalNotes: "Day-of board solo seed.",
  }),
  job({
    id: "job-thu-nguyen-walk",
    title: "Campus punch list",
    service: "Property Maintenance",
    status: "scheduled",
    priority: "normal",
    date: "2026-12-04",
    startTime: "13:00",
    durationMinutes: 120,
    crewId: "crew-bay",
    assigneeId: "mem-diego",
    address: "1 Campus Dr, Berkeley, CA",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    sortOrder: 40,
    internalNotes: "Bay afternoon.",
  }),
  job({
    id: "job-thu-irrigation",
    title: "Irrigation zone repair",
    service: "Irrigation",
    status: "in_progress",
    priority: "high",
    date: "2026-12-04",
    startTime: "08:00",
    durationMinutes: 90,
    crewId: "crew-north",
    assigneeId: "mem-priya",
    address: "2200 Shattuck Ave, Berkeley, CA",
    customerId: "cus-chen",
    siteId: "site-chen-1",
    sortOrder: 5,
    internalNotes: "North live Working.",
  }),
];

export const DEMO_CREWS: AgentCrew[] = [
  {
    id: "crew-north",
    name: "North Route",
    color: "#1f7a68",
    memberIds: ["mem-owner", "mem-jordan", "mem-priya"],
    workStart: "07:30",
    workEnd: "16:30",
  },
  {
    id: "crew-bay",
    name: "Bay Facilities",
    color: "#2f5d9f",
    memberIds: ["mem-alex", "mem-diego", "mem-sam"],
    workStart: "08:00",
    workEnd: "17:00",
  },
];

export const DEMO_TECHS: AgentTech[] = [
  {
    id: "mem-jordan",
    fullName: "Jordan Lee",
    roleId: "crew_standard",
    status: "active",
    crewIds: ["crew-north"],
  },
  {
    id: "mem-priya",
    fullName: "Priya Shah",
    roleId: "crew_chief",
    status: "active",
    crewIds: ["crew-north"],
  },
  {
    id: "mem-alex",
    fullName: "Alex Rivera",
    roleId: "crew_chief",
    status: "active",
    crewIds: ["crew-bay"],
  },
  {
    id: "mem-diego",
    fullName: "Diego Ortiz",
    roleId: "crew_standard",
    status: "active",
    crewIds: ["crew-bay"],
  },
  {
    id: "mem-casey",
    fullName: "Casey Nguyen",
    roleId: "crew_standard",
    status: "active",
    crewIds: [],
  },
];

type DemoState = {
  jobs: AgentJob[];
  keys: Map<string, { prefix: string; name: string; createdAt: string }>;
};

declare global {
  // eslint-disable-next-line no-var
  var __proflowBeccaDemo: DemoState | undefined;
}

function state(): DemoState {
  if (!globalThis.__proflowBeccaDemo) {
    globalThis.__proflowBeccaDemo = {
      jobs: structuredClone(INITIAL_JOBS),
      keys: new Map([
        [
          hashApiKey(DEMO_API_KEY),
          {
            prefix: DEMO_API_KEY.slice(0, 16),
            name: "Built-in demo key",
            createdAt: seedAt,
          },
        ],
      ]),
    };
  }
  return globalThis.__proflowBeccaDemo;
}

export function demoListJobs(date?: string): AgentJob[] {
  const jobs = state().jobs;
  return date ? jobs.filter((job) => job.date === date) : [...jobs];
}

export function demoGetJob(jobId: string): AgentJob | undefined {
  return state().jobs.find((job) => job.id === jobId);
}

export function demoUpsertJob(job: AgentJob): AgentJob {
  const s = state();
  const idx = s.jobs.findIndex((row) => row.id === job.id);
  if (idx >= 0) s.jobs[idx] = job;
  else s.jobs.push(job);
  return job;
}

export function demoHasKey(apiKey: string): boolean {
  return state().keys.has(hashApiKey(apiKey));
}

export function demoRegisterKey(
  apiKey: string,
  meta: { prefix: string; name: string },
): void {
  state().keys.set(hashApiKey(apiKey), {
    ...meta,
    createdAt: new Date().toISOString(),
  });
}

export function demoListKeys(): Array<{
  prefix: string;
  name: string;
  createdAt: string;
  demo: true;
}> {
  return [...state().keys.values()].map((row) => ({ ...row, demo: true as const }));
}

export function demoReset(): void {
  globalThis.__proflowBeccaDemo = {
    jobs: structuredClone(INITIAL_JOBS),
    keys: new Map([
      [
        hashApiKey(DEMO_API_KEY),
        {
          prefix: DEMO_API_KEY.slice(0, 16),
          name: "Built-in demo key",
          createdAt: seedAt,
        },
      ],
    ]),
  };
}

export function isAgentStatus(value: string): value is AgentJobStatus {
  return (
    value === "scheduled" ||
    value === "en_route" ||
    value === "in_progress" ||
    value === "paused" ||
    value === "done" ||
    value === "cancelled" ||
    value === "rescheduled"
  );
}
