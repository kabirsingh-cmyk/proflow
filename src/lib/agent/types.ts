/** Public shapes for the Becca / external agent dispatch API. */

export type AgentJobStatus =
  | "scheduled"
  | "en_route"
  | "in_progress"
  | "paused"
  | "done"
  | "cancelled"
  | "rescheduled";

export type AgentJob = {
  id: string;
  title: string;
  service: string;
  status: AgentJobStatus;
  priority: "normal" | "high" | "urgent";
  date: string;
  startTime: string;
  durationMinutes: number;
  crewId: string | null;
  assigneeId: string | null;
  address: string;
  customerId: string | null;
  siteId: string | null;
  onDemand: boolean;
  sortOrder: number;
  internalNotes: string;
  updatedAt: string;
};

export type AgentCrew = {
  id: string;
  name: string;
  color: string;
  memberIds: string[];
  workStart: string;
  workEnd: string;
};

export type AgentTech = {
  id: string;
  fullName: string;
  roleId: string;
  status: string;
  crewIds: string[];
};

export type AgentLane = {
  id: string;
  kind: "unassigned" | "crew" | "solo";
  label: string;
  jobIds: string[];
  jobs: AgentJob[];
};

export type AgentBoard = {
  date: string;
  mode: "live" | "demo";
  org: { id: string; name: string; slug: string };
  lanes: AgentLane[];
  jobs: AgentJob[];
  crews: AgentCrew[];
  techs: AgentTech[];
};

export type AgentConflict = {
  jobId: string;
  otherJobId: string;
  kind: "overlap" | "double_book";
  message: string;
};

export type AssignMode = "crew" | "solo" | "unassign";

export type AssignRequest = {
  jobId: string;
  date?: string;
  mode: AssignMode;
  crewId?: string | null;
  assigneeId?: string | null;
  force?: boolean;
};

export type StatusRequest = {
  jobId: string;
  status: AgentJobStatus;
};
