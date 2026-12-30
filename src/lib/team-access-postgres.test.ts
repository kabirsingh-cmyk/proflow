import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";

function psqlArgs(extra: string[]): string[] {
  const database = process.env.PGDATABASE || "proflow_mig";
  if (process.env.PGHOST || process.env.PGUSER || process.env.CI) {
    return ["psql", "-d", database, ...extra];
  }
  return ["sudo", "-u", "postgres", "psql", "-d", database, ...extra];
}

function dbReady(): boolean {
  const [command, ...args] = psqlArgs(["-tAc", "select 1"]);
  const result = spawnSync(command, args, { encoding: "utf8" });
  return result.status === 0 && result.stdout.trim() === "1";
}

const ready = dbReady();
if (process.env.CI && !ready) {
  throw new Error("Postgres team access tests must run in CI and were not skipped.");
}

function sqlLiteral(value: string): string {
  if (value.includes("$q$")) throw new Error("unsafe SQL value");
  return `$q$${value}$q$`;
}

function runSql(sql: string): string {
  const [command, ...args] = psqlArgs([
    "-v",
    "ON_ERROR_STOP=1",
    "-tA",
    "-c",
    sql,
  ]);
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || "psql failed");
  }
  return result.stdout.trim();
}

function actAsSql(userId: string): string {
  return `
    select set_config('request.jwt.claims',
      json_build_object('sub', ${sqlLiteral(userId)}, 'role', 'authenticated', 'aal', 'aal1')::text, false);
    select set_config('request.jwt.claim.sub', ${sqlLiteral(userId)}, false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `;
}

describe("team access database", { skip: !ready }, () => {
  it("hides shop rows after access is ended", () => {
    const orgId = randomUUID();
    const ownerId = randomUUID();
    const techId = randomUUID();
    const memberId = `mem-${randomUUID()}`;
    runSql(`
      insert into auth.users (id, email) values
        (${sqlLiteral(ownerId)}::uuid, 'owner-access@shop.test'),
        (${sqlLiteral(techId)}::uuid, 'tech-access@shop.test');
      insert into public.organizations (id, name, slug)
        values (${sqlLiteral(orgId)}::uuid, 'Access Shop', ${sqlLiteral(`access-${orgId.slice(0, 8)}`)});
      insert into public.organization_members (organization_id, user_id, role) values
        (${sqlLiteral(orgId)}::uuid, ${sqlLiteral(ownerId)}::uuid, 'owner'),
        (${sqlLiteral(orgId)}::uuid, ${sqlLiteral(techId)}::uuid, 'tech');
      insert into public.team_members (id, organization_id, full_name, auth_user_id)
        values (${sqlLiteral(memberId)}, ${sqlLiteral(orgId)}::uuid, 'Alex Tech', ${sqlLiteral(techId)}::uuid);
    `);

    const before = runSql(`
      ${actAsSql(techId)}
      set role authenticated;
      select count(*) from public.team_members_visible where organization_id = ${sqlLiteral(orgId)}::uuid;
      reset role;
    `);
    assert.equal(before.split("\n").find((line) => /^\d+$/.test(line)), "1");

    runSql(`
      ${actAsSql(ownerId)}
      set role authenticated;
      delete from public.organization_members
        where organization_id = ${sqlLiteral(orgId)}::uuid
          and user_id = ${sqlLiteral(techId)}::uuid;
      reset role;
    `);

    const after = runSql(`
      ${actAsSql(techId)}
      set role authenticated;
      select count(*) from public.team_members_visible where organization_id = ${sqlLiteral(orgId)}::uuid;
      reset role;
    `);
    assert.equal(after.split("\n").find((line) => /^\d+$/.test(line)), "0");
  });
});
