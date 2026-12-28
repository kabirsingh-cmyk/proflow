import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { MembershipRole } from "../permissions.ts";
import { DEFAULT_MEMBERS, type TeamMember } from "../team.ts";
import { clearOwnVersionSteps } from "./save-if-unchanged.ts";
import {
  persistTeamMembers,
  type TeamMembersWriter,
} from "./team-member-persist.ts";

const PAY_COLUMNS = ["pay_type", "pay_rate_cents", "pay_notes"] as const;

type WriteCall = {
  payload: Record<string, unknown> | Record<string, unknown>[];
  filters: Array<{ column: string; value: string }>;
};

type QueryResult = Promise<{
  data?: Array<{ version?: number }> | { version?: number } | null;
  error: { message: string } | null;
}> & {
  eq: (column: string, value: string | number) => QueryResult;
  select: (columns?: string) => QueryResult;
  maybeSingle: () => QueryResult;
};

function cloneMember(overrides: Partial<TeamMember> = {}): TeamMember {
  return { ...DEFAULT_MEMBERS[0], version: 1, ...overrides };
}

function rowsOf(
  payload: Record<string, unknown> | Record<string, unknown>[],
): Record<string, unknown>[] {
  return Array.isArray(payload) ? payload : [payload];
}

function queryResult(
  result: {
    data?: Array<{ version?: number }> | { version?: number } | null;
    error: { message: string } | null;
  },
  next: {
    eq: (column: string, value: string | number) => QueryResult;
    select: (columns?: string) => QueryResult;
    maybeSingle: () => QueryResult;
  },
): QueryResult {
  return Object.assign(Promise.resolve(result), next);
}

function fakeWriter(options?: {
  updateError?: { message: string } | null;
}): {
  writer: TeamMembersWriter;
  inserts: WriteCall[];
  updates: WriteCall[];
} {
  const inserts: WriteCall[] = [];
  const updates: WriteCall[] = [];
  let version = 1;
  const member = { ...DEFAULT_MEMBERS[0], version: 1 } as unknown as Record<string, unknown>;

  const writer: TeamMembersWriter = {
    from(table) {
      assert.ok(table === "team_members" || table === "team_members_visible");
      return {
        insert(payload) {
          inserts.push({ payload, filters: [] });
          version = 1;
          return Promise.resolve({ error: null });
        },
        update(payload) {
          const call: WriteCall = { payload, filters: [] };
          let settled = false;
          const settle = () => {
            if (!settled) {
              settled = true;
              updates.push(call);
              if (!options?.updateError) version += 1;
              member.version = version;
            }
            return {
              data: [{ version }],
              error: options?.updateError ?? null,
            };
          };
          const chain = {
            eq(column: string, value: string | number) {
              call.filters.push({ column, value: String(value) });
              return queryResult(settle(), chain);
            },
            select() {
              return queryResult(settle(), chain);
            },
            maybeSingle() {
              return queryResult({ data: { version }, error: null }, chain);
            },
          };
          return chain as never;
        },
        select(columns: string) {
          if (table === "team_members" && columns.split(",").some((column) => column.trim() === "*")) {
            const denied = {
              data: null,
              error: { message: "permission denied for table team_members" },
            };
            const chain = {
              eq() {
                return queryResult(denied, chain);
              },
              select() {
                return queryResult(denied, chain);
              },
              maybeSingle() {
                return queryResult(denied, chain);
              },
            };
            return chain as never;
          }
          const chain = {
            eq() {
              return queryResult({ data: { ...member, version }, error: null }, chain);
            },
            select() {
              return queryResult({ data: { ...member, version }, error: null }, chain);
            },
            maybeSingle() {
              return queryResult({ data: { ...member, version }, error: null }, chain);
            },
          };
          return chain as never;
        },
      };
    },
  };

  return { writer, inserts, updates };
}

async function save(input: {
  members: TeamMember[];
  previous?: TeamMember[];
  role: MembershipRole | null;
  updateError?: { message: string } | null;
}) {
  clearOwnVersionSteps();
  const fake = fakeWriter({ updateError: input.updateError });
  await persistTeamMembers(
    fake.writer,
    "org-1",
    input.members,
    input.previous ?? [],
    input.role,
  );
  return fake;
}

describe("team member persist", () => {
  it("never puts pay columns in the insert payload", async () => {
    const member = cloneMember({
      payType: "hourly",
      payRateCents: 4200,
      payNotes: "Night differential",
      version: undefined,
    });
    const { inserts } = await save({
      members: [member, cloneMember({ id: "mem-2", fullName: "Alex", version: undefined })],
      role: "owner",
    });

    assert.equal(inserts.length, 2);
    for (const call of inserts) {
      for (const row of rowsOf(call.payload)) {
        for (const column of PAY_COLUMNS) {
          assert.equal(Object.hasOwn(row, column), false);
        }
        assert.equal(row.organization_id, "org-1");
      }
    }
  });

  it("updates an existing member only at the loaded version", async () => {
    const previous = cloneMember({ title: "Lead dispatcher" });
    const next = cloneMember({ title: "Dispatcher" });
    const { inserts, updates } = await save({
      members: [next],
      previous: [previous],
      role: "office",
    });

    assert.equal(inserts.length, 0);
    const rowUpdate = updates.find(
      (call) =>
        call.payload &&
        !Array.isArray(call.payload) &&
        "title" in call.payload,
    );
    assert.ok(rowUpdate);
    assert.equal(
      Object.hasOwn(rowUpdate.payload as Record<string, unknown>, "pay_type"),
      false,
    );
    assert.deepEqual(rowUpdate.filters, [
      { column: "id", value: previous.id },
      { column: "organization_id", value: "org-1" },
      { column: "version", value: "1" },
    ]);
  });

  it("updates pay once when pay changed", async () => {
    const previous = cloneMember({
      payType: "hourly",
      payRateCents: 4200,
      payNotes: "",
    });
    const next = cloneMember({
      payType: "hourly",
      payRateCents: 4800,
      payNotes: "Lead rate",
    });
    const { updates } = await save({
      members: [next],
      previous: [previous],
      role: "admin",
    });

    const payUpdate = updates.find(
      (call) =>
        call.payload &&
        !Array.isArray(call.payload) &&
        "pay_rate_cents" in call.payload,
    );
    assert.ok(payUpdate);
    assert.deepEqual(payUpdate.payload, {
      pay_rate_cents: 4800,
      pay_notes: "Lead rate",
    });
    assert.deepEqual(payUpdate.filters, [
      { column: "id", value: previous.id },
      { column: "organization_id", value: "org-1" },
      { column: "version", value: "1" },
    ]);
  });

  it("does not update pay when pay is unchanged", async () => {
    const member = cloneMember({
      payType: "salary",
      payRateCents: 9000000,
      payNotes: "Office",
      title: "Dispatcher",
    });
    const { updates } = await save({
      members: [member],
      previous: [cloneMember({ ...member, title: "Lead dispatcher" })],
      role: "office",
    });

    assert.equal(
      updates.some(
        (call) =>
          call.payload &&
          !Array.isArray(call.payload) &&
          "pay_rate_cents" in call.payload,
      ),
      false,
    );
  });

  it("never writes pay as a technician", async () => {
    const previous = cloneMember({
      payType: "none",
      payRateCents: null,
      payNotes: "",
    });
    const next = cloneMember({
      payType: "hourly",
      payRateCents: 4200,
      payNotes: "Should not save",
    });
    const { inserts, updates } = await save({
      members: [next],
      previous: [previous],
      role: "tech",
    });

    assert.equal(inserts.length, 0);
    for (const call of updates) {
      for (const row of rowsOf(call.payload)) {
        for (const column of PAY_COLUMNS) {
          assert.equal(Object.hasOwn(row, column), false);
        }
      }
    }
  });

  it("writes pay for a new member when the role can save pay", async () => {
    const member = cloneMember({
      id: "mem-new",
      payType: "hourly",
      payRateCents: 3500,
      payNotes: "",
      version: undefined,
    });
    const { updates } = await save({
      members: [member],
      previous: [],
      role: "owner",
    });
    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0].payload, {
      pay_type: "hourly",
      pay_rate_cents: 3500,
      pay_notes: "",
    });
    assert.deepEqual(updates[0].filters, [
      { column: "id", value: "mem-new" },
      { column: "organization_id", value: "org-1" },
      { column: "version", value: "1" },
    ]);
  });

  it("throws when the pay update fails", async () => {
    const previous = cloneMember({ payRateCents: 4200 });
    const next = cloneMember({ payRateCents: 5000 });
    await assert.rejects(
      () =>
        save({
          members: [next],
          previous: [previous],
          role: "owner",
          updateError: { message: "pay failed" },
        }),
      (error: unknown) =>
        Boolean(
          error &&
            typeof error === "object" &&
            "message" in error &&
            error.message === "pay failed",
        ),
    );
  });

  it("refuses a select of every team_members column", async () => {
    const fake = fakeWriter();
    const denied = await fake.writer
      .from("team_members")
      .select("*")
      .eq("id", "mem-1")
      .eq("organization_id", "org-1")
      .maybeSingle();
    assert.equal(denied.data, null);
    assert.match(denied.error?.message ?? "", /permission denied/);
  });

  it("keeps store.ts team saves on the pay-safe persist path", () => {
    const store = readFileSync(new URL("./store.ts", import.meta.url), "utf8");
    assert.match(store, /persistTeamMembers/);
    assert.doesNotMatch(store, /memberToRow\(/);
    const upserts = [
      ...store.matchAll(/from\("team_members"\)\s*\.upsert\(/g),
    ];
    assert.equal(upserts.length, 0);
  });
});
