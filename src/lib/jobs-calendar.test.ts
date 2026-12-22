import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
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
