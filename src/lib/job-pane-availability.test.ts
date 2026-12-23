import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  availableDates,
  availableStartTimes,
  paneAvailabilityRange,
  paneDurationMinutes,
  paneScheduleDate,
  techFitsSlot,
} from "./job-pane-availability.ts";
import type { Job } from "./schedule.ts";
import type { TeamMember } from "./team.ts";

function member(
  patch: Partial<TeamMember> & Pick<TeamMember, "id" | "preferredShift" | "availabilityDays">,
): TeamMember {
  return {
    fullName: patch.id,
    title: "",
    email: "",
    phone: "",
    secondaryPhone: "",
    preferredContact: "text",
    photoDataUrl: null,
    homeAddress: { line1: "", city: "", state: "", zip: "" },
    smsOptIn: false,
    employeeId: "",
    employmentType: "w2",
    employmentStatus: "full_time",
    hireDate: null,
    skills: [],
    credentials: [],
    maxJobsPerDay: null,
    payType: "none",
    payRateCents: null,
    payNotes: "",
    vehicleLabel: "",
    equipmentNotes: "",
    emergencyName: "",
    emergencyPhone: "",
    emergencyRelation: "",
    activity: [],
    roleId: "crew_standard",
    status: "active",
    crewIds: [],
    authUserId: null,
    invitedAt: null,
    joinedAt: null,
    notes: "",
    createdAt: "",
    updatedAt: "",
    ...patch,
  };
}

function job(patch: Partial<Job> & Pick<Job, "id" | "date" | "startTime" | "assigneeId">): Job {
  return {
    kind: "job",
    title: patch.id,
    service: "",
    customerId: null,
    siteId: null,
    address: "",
    crewId: null,
    durationMinutes: 60,
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    seriesId: null,
    recurrenceEndDate: null,
    visitBillingMode: "per_visit",
    sortOrder: 0,
    driveMinutes: null,
    liveEtaMinutes: null,
    liveEtaUpdatedAt: null,
    liveEtaStatus: null,
    lat: null,
    lng: null,
    priceCents: null,
    retentionBps: 0,
    billingType: "time_and_materials",
    priceBookLines: [],
    onDemand: false,
    rescheduledFrom: null,
    notes: "",
    internalNotes: "",
    accessNotes: "",
    startedAt: null,
    pausedAt: null,
    onSiteAccumulatedMs: 0,
    visitNotes: "",
    customerReportNotes: "",
    checklistItems: [],
    attachedChecklists: [],
    charges: [],
    beforePhotos: [],
    afterPhotos: [],
    invoiceId: null,
    completedAt: null,
    workOrderPhase: "open",
    visits: [],
    currentVisitIndex: 1,
    partsQuoteId: null,
    createdAt: "",
    updatedAt: "",
    ...patch,
  } as Job;
}

const morning = member({
  id: "mem-morning",
  preferredShift: "morning",
  availabilityDays: [1, 2, 3, 4, 5],
});
const dayTech = member({
  id: "mem-day",
  preferredShift: "day",
  availabilityDays: [1, 2, 3, 5],
});

describe("schedule pane availability", () => {
  it("shows a tech only for a date and time inside that tech's availability", () => {
    const slot = {
      date: "2026-12-02",
      startTime: "13:00",
      durationMinutes: 60,
      crewId: null,
      jobId: "job-open",
    };
    assert.equal(techFitsSlot(morning, slot, [], null), false);
    assert.equal(techFitsSlot(dayTech, slot, [], null), true);
    assert.equal(
      techFitsSlot(dayTech, { ...slot, date: "2026-12-03" }, [], null),
      false,
    );
  });

  it("hides a start time that overlaps another job for the selected tech", () => {
    const jobs = [
      job({
        id: "job-busy",
        date: "2026-12-02",
        startTime: "13:00",
        assigneeId: "mem-day",
      }),
    ];
    const slot = {
      date: "2026-12-02",
      startTime: "13:00",
      durationMinutes: 60,
      crewId: null,
      jobId: "job-open",
    };
    const times = availableStartTimes(dayTech, slot, jobs, null);
    assert.equal(times.includes("13:00"), true);
    assert.equal(times.includes("13:30"), false);
    assert.equal(times.includes("14:00"), true);
    const dates = availableDates(dayTech, slot, jobs, null, "2026-12-02");
    assert.equal(dates.includes("2026-12-03"), false);
    assert.equal(dates.includes("2026-12-02"), true);
  });

  it("does not offer Tuesday 9:00 when that tech is already booked Tuesday", () => {
    const monday = "2026-11-30";
    const tuesday = "2026-12-01";
    const range = paneAvailabilityRange(monday);
    assert.equal(range.from <= tuesday && tuesday <= range.to, true);
    const booked = job({
      id: "job-tuesday",
      date: tuesday,
      startTime: "09:00",
      assigneeId: "mem-day",
    });
    const mondayOnly: Job[] = [];
    const slot = {
      date: tuesday,
      startTime: "10:00",
      durationMinutes: 60,
      crewId: null,
      jobId: "job-open",
    };
    assert.equal(techFitsSlot(dayTech, { ...slot, startTime: "09:00" }, mondayOnly, null), true);
    assert.equal(
      availableStartTimes(dayTech, slot, mondayOnly, null).includes("09:00"),
      true,
    );
    assert.equal(
      techFitsSlot(dayTech, { ...slot, startTime: "09:00" }, [booked], null),
      false,
    );
    assert.equal(
      availableStartTimes(dayTech, slot, [booked], null).includes("09:00"),
      false,
    );
  });

  it("accepts a finished date and duration and rejects incomplete values", () => {
    assert.equal(paneScheduleDate("2026-12-02"), "2026-12-02");
    assert.equal(paneScheduleDate("2026-12"), null);
    assert.equal(paneScheduleDate("1999-12-02"), null);
    assert.equal(paneDurationMinutes("120"), 120);
    assert.equal(paneDurationMinutes("12"), null);
    assert.equal(paneDurationMinutes(""), null);
  });
});
