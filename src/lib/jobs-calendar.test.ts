import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  RESOURCE_DAY_END_HOUR,
  RESOURCE_DAY_HOURS,
  RESOURCE_DAY_START_HOUR,
  resourceDayClock,
  resourceDayJobLayout,
  resourceHourLabel,
  schedulerRowIdForJob,
  schedulerRows,
  snapQuarterHour,
} from "./jobs-calendar.ts";
import type { Crew, TeamMember } from "./team.ts";

const crews = [
  {
    id: "crew-north",
    name: "East Bay Plant",
    color: "#1f7a68",
    startLocation: "",
    endLocation: "",
    workStart: "07:30",
    workEnd: "16:30",
    workDays: [1, 2, 3, 4, 5],
    memberIds: ["mem-jordan"],
    createdAt: "",
    updatedAt: "",
  },
] as Crew[];

const solos = [
  { id: "mem-casey", fullName: "Casey Holt", email: "casey@example.com", title: "Solo tech · HVAC" },
] as TeamMember[];

describe("jobs calendar rows", () => {
  it("lists unassigned, crews, then solo techs", () => {
    const rows = schedulerRows(crews, solos);
    assert.deepEqual(
      rows.map((row) => row.id),
      ["unassigned", "crew-north", "mem-casey"],
    );
  });

  it("places crew jobs, solo jobs, and unassigned jobs on the matching row", () => {
    const soloIds = new Set(["mem-casey"]);
    assert.equal(
      schedulerRowIdForJob({ crewId: "crew-north", assigneeId: "mem-jordan" }, soloIds),
      "crew-north",
    );
    assert.equal(
      schedulerRowIdForJob({ crewId: null, assigneeId: "mem-casey" }, soloIds),
      "mem-casey",
    );
    assert.equal(
      schedulerRowIdForJob({ crewId: null, assigneeId: null }, soloIds),
      "unassigned",
    );
  });

  it("snaps resize to 15 minutes", () => {
    assert.equal(snapQuarterHour(8 * 60 + 7), 8 * 60);
    assert.equal(snapQuarterHour(8 * 60 + 8), 8 * 60 + 15);
  });
});

describe("jobs day grid hours", () => {
  it("covers a full 24-hour day from midnight to midnight", () => {
    assert.equal(RESOURCE_DAY_START_HOUR, 0);
    assert.equal(RESOURCE_DAY_END_HOUR, 24);
    assert.equal(RESOURCE_DAY_HOURS.length, 24);
    assert.equal(RESOURCE_DAY_HOURS[0], 0);
    assert.equal(RESOURCE_DAY_HOURS[RESOURCE_DAY_HOURS.length - 1], 23);
  });

  it("labels midnight, morning, noon, and late evening", () => {
    assert.equal(resourceHourLabel(0), "12a");
    assert.equal(resourceHourLabel(6), "6a");
    assert.equal(resourceHourLabel(12), "12p");
    assert.equal(resourceHourLabel(23), "11p");
  });

  it("keeps early and late clock times that the week grid would clamp", () => {
    assert.equal(resourceDayClock(0), "00:00");
    assert.equal(resourceDayClock(5 * 60 + 15), "05:15");
    assert.equal(resourceDayClock(23 * 60 + 45), "23:45");
  });

  it("places overnight jobs on the full-day axis", () => {
    assert.deepEqual(resourceDayJobLayout(0, 60), { left: 0, width: (60 / (24 * 60)) * 100 });
    assert.deepEqual(resourceDayJobLayout(23 * 60, 60), {
      left: ((23 * 60) / (24 * 60)) * 100,
      width: (60 / (24 * 60)) * 100,
    });
    const overnight = resourceDayJobLayout(23 * 60 + 30, 90);
    assert.equal(overnight.left, ((23 * 60 + 30) / (24 * 60)) * 100);
    assert.equal(overnight.width, (30 / (24 * 60)) * 100);
  });
});
