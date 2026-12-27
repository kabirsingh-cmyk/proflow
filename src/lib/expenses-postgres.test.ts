import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  createExpense,
  ensureExpensesHydrated,
  setExpenseRemoteForTests,
  updateExpense,
  type Expense,
} from "./expenses.ts";
import {
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

function psqlArgs(extra: string[]): string[] {
  const database = process.env.PGDATABASE || "proflow_mig";
  if (process.env.PGHOST || process.env.PGUSER || process.env.CI) {
    return ["psql", "-d", database, ...extra];
  }
  return ["sudo", "-u", "postgres", "psql", "-d", database, ...extra];
}

function dbReady(): boolean {
  const [command, ...args] = psqlArgs([
    "-tAc",
    "select 1 from information_schema.columns where table_name = 'expenses' and column_name = 'receipt_path'",
  ]);
  const result = spawnSync(command, args, { encoding: "utf8" });
  return result.status === 0 && result.stdout.trim() === "1";
}

const ready = dbReady();
if (process.env.CI && !ready) {
  throw new Error("Postgres expense tests must run in CI and were not skipped.");
}

function sqlLiteral(value: string | number | null | undefined): string {
  if (value == null) return "null";
  if (typeof value === "number") return String(value);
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
  const lines = result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.at(-1) ?? "";
}

function trySql(sql: string): { ok: boolean; out: string } {
  const [command, ...args] = psqlArgs([
    "-v",
    "ON_ERROR_STOP=1",
    "-tA",
    "-c",
    sql,
  ]);
  const result = spawnSync(command, args, { encoding: "utf8" });
  return {
    ok: result.status === 0,
    out: `${result.stdout || ""}${result.stderr || ""}`,
  };
}

type Shop = {
  orgId: string;
  otherOrgId: string;
  officeUser: string;
  techUser: string;
  otherTech: string;
  otherOffice: string;
  techMember: string;
};

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;
let shop: Shop | null = null;

function installDom() {
  browserWindow = new Window({ url: "http://localhost/" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document",
    "Event",
    "CustomEvent",
    "localStorage",
    "sessionStorage",
    "HTMLElement",
  ] as const) {
    scope[key] = browserWindow[key];
  }
  scope.window = browserWindow;
}

function actAsSql(userId: string): string {
  return `
    select set_config('request.jwt.claims',
      json_build_object('sub', ${sqlLiteral(userId)}, 'role', 'authenticated', 'aal', 'aal1')::text, false);
    select set_config('request.jwt.claim.sub', ${sqlLiteral(userId)}, false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `;
}

function asUser(userId: string, sql: string): string {
  return runSql(`
    ${actAsSql(userId)}
    set role authenticated;
    ${sql}
  `);
}

function asUserTry(userId: string, sql: string): { ok: boolean; out: string } {
  return trySql(`
    ${actAsSql(userId)}
    set role authenticated;
    ${sql}
  `);
}

function seedShop(): Shop {
  const next: Shop = {
    orgId: randomUUID(),
    otherOrgId: randomUUID(),
    officeUser: randomUUID(),
    techUser: randomUUID(),
    otherTech: randomUUID(),
    otherOffice: randomUUID(),
    techMember: `mem-${randomUUID()}`,
  };
  const slug = `ex-${next.orgId.slice(0, 8)}`;
  const otherSlug = `eo-${next.otherOrgId.slice(0, 8)}`;
  runSql(`
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values
      (${sqlLiteral(next.officeUser)}::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated', ${sqlLiteral(`${slug}-office@example.com`)}, 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      (${sqlLiteral(next.techUser)}::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated', ${sqlLiteral(`${slug}-tech@example.com`)}, 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      (${sqlLiteral(next.otherOffice)}::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated', ${sqlLiteral(`${otherSlug}-office@example.com`)}, 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      (${sqlLiteral(next.otherTech)}::uuid, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated', ${sqlLiteral(`${otherSlug}-tech@example.com`)}, 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now());
    insert into public.organizations (id, name, slug)
    values
      (${sqlLiteral(next.orgId)}::uuid, 'Receipt Shop', ${sqlLiteral(slug)}),
      (${sqlLiteral(next.otherOrgId)}::uuid, 'Other Shop', ${sqlLiteral(otherSlug)});
    insert into public.organization_members (organization_id, user_id, role)
    values
      (${sqlLiteral(next.orgId)}::uuid, ${sqlLiteral(next.officeUser)}::uuid, 'office'),
      (${sqlLiteral(next.orgId)}::uuid, ${sqlLiteral(next.techUser)}::uuid, 'tech'),
      (${sqlLiteral(next.otherOrgId)}::uuid, ${sqlLiteral(next.otherOffice)}::uuid, 'office'),
      (${sqlLiteral(next.otherOrgId)}::uuid, ${sqlLiteral(next.otherTech)}::uuid, 'tech');
    insert into public.team_members (id, organization_id, full_name, auth_user_id)
    values (${sqlLiteral(next.techMember)}, ${sqlLiteral(next.orgId)}::uuid, 'Alex Rivera', ${sqlLiteral(next.techUser)}::uuid);
  `);
  return next;
}

function rowFromDb(raw: Record<string, unknown>): Expense {
  return {
    id: String(raw.id),
    vendor: String(raw.vendor ?? ""),
    expenseDate: (raw.expense_date as string | null) ?? null,
    totalCents: Number(raw.total_cents ?? 0),
    currency: String(raw.currency ?? "USD"),
    category: String(raw.category ?? ""),
    lineHints: [],
    receiptMime: (raw.receipt_mime as string | null) ?? null,
    receiptName: (raw.receipt_name as string | null) ?? null,
    receiptPath: (raw.receipt_path as string | null) ?? null,
    rawEntities: null,
    jobId: (raw.job_id as string | null) ?? null,
    isShopCost: raw.is_shop_cost === true,
    status: raw.status === "void" ? "void" : "saved",
    qboSyncStatus: "unlinked",
    qboTxnId: null,
    notes: String(raw.notes ?? ""),
    createdByName: String(raw.created_by_name ?? ""),
    createdByUserId: (raw.created_by_user_id as string | null) ?? null,
    createdAt: String(raw.created_at),
    updatedAt: String(raw.updated_at),
    ocrMode: null,
  };
}

function installRemote(userId: string, hideHint?: { hide: boolean }) {
  setExpenseRemoteForTests({
    async load(orgId, hideAmounts) {
      if (hideHint) hideHint.hide = hideAmounts;
      const columns = hideAmounts
        ? "id, vendor, expense_date, currency, category, receipt_mime, receipt_name, receipt_path, job_id, is_shop_cost, status, notes, created_by_name, created_by_user_id, created_at, updated_at"
        : "id, vendor, expense_date, total_cents, currency, category, receipt_mime, receipt_name, receipt_path, job_id, is_shop_cost, status, notes, created_by_name, created_by_user_id, created_at, updated_at";
      const raw = asUser(
        userId,
        `select coalesce(json_agg(t), '[]'::json) from (
           select ${columns} from public.expenses
           where organization_id = ${sqlLiteral(orgId)}::uuid and status <> 'void'
         ) t;`,
      );
      const parsed = JSON.parse(raw || "[]") as Record<string, unknown>[];
      return parsed.map(rowFromDb);
    },
    async insert(orgId, expense) {
      asUser(
        userId,
        `insert into public.expenses (
           id, organization_id, vendor, expense_date, total_cents, currency, category,
           receipt_mime, receipt_name, receipt_path, job_id, is_shop_cost, status, notes,
           created_by_name, created_by_user_id
         ) values (
           ${sqlLiteral(expense.id)}, ${sqlLiteral(orgId)}::uuid, ${sqlLiteral(expense.vendor)},
           ${sqlLiteral(expense.expenseDate)}, ${expense.totalCents}, ${sqlLiteral(expense.currency)},
           ${sqlLiteral(expense.category)}, ${sqlLiteral(expense.receiptMime)}, ${sqlLiteral(expense.receiptName)},
           ${sqlLiteral(expense.receiptPath)}, ${sqlLiteral(expense.jobId)}, ${expense.isShopCost},
           ${sqlLiteral(expense.status)}, ${sqlLiteral(expense.notes)}, ${sqlLiteral(expense.createdByName)},
           ${sqlLiteral(expense.createdByUserId)}::uuid
         );`,
      );
    },
    async update(orgId, id, patch) {
      const sets: string[] = [];
      if (typeof patch.vendor === "string") sets.push(`vendor = ${sqlLiteral(patch.vendor)}`);
      if (typeof patch.notes === "string") sets.push(`notes = ${sqlLiteral(patch.notes)}`);
      if (typeof patch.total_cents === "number") {
        sets.push(`total_cents = ${patch.total_cents}`);
      }
      if (patch.job_id === null || typeof patch.job_id === "string") {
        sets.push(`job_id = ${sqlLiteral(patch.job_id as string | null)}`);
      }
      if (typeof patch.status === "string") sets.push(`status = ${sqlLiteral(patch.status)}`);
      if (!sets.length) return 0;
      const raw = asUser(
        userId,
        `with updated as (
           update public.expenses set ${sets.join(", ")}
           where organization_id = ${sqlLiteral(orgId)}::uuid and id = ${sqlLiteral(id)}
           returning id
         ) select count(*) from updated;`,
      );
      return Number(raw || "0");
    },
    async upload(path) {
      asUser(
        userId,
        `insert into storage.objects (bucket_id, name, owner)
         values ('expense-receipts', ${sqlLiteral(path)}, ${sqlLiteral(userId)}::uuid);`,
      );
    },
  });
}

describe("expense receipts against Postgres", { skip: !ready }, () => {
  beforeEach(() => {
    installDom();
    resetWorkspaceSessionForTests();
    shop = seedShop();
    // The billing write check reads support sessions. This test database
    // does not grant that read, and saving a receipt has to pass the check.
    runSql(`grant select on public.support_sessions to authenticated;`);
  });

  afterEach(async () => {
    setExpenseRemoteForTests(null);
    if (shop) {
      runSql(`
        delete from storage.objects where bucket_id = 'expense-receipts'
          and (name like ${sqlLiteral(`${shop.orgId}/%`)} or name like ${sqlLiteral(`${shop.otherOrgId}/%`)});
        delete from public.organizations where id in (
          ${sqlLiteral(shop.orgId)}::uuid, ${sqlLiteral(shop.otherOrgId)}::uuid
        );
        delete from auth.users where id in (
          ${sqlLiteral(shop.officeUser)}::uuid,
          ${sqlLiteral(shop.techUser)}::uuid,
          ${sqlLiteral(shop.otherOffice)}::uuid,
          ${sqlLiteral(shop.otherTech)}::uuid
        );
      `);
    }
    shop = null;
    runSql(`revoke select on public.support_sessions from authenticated;`);
    resetWorkspaceSessionForTests();
    await browserWindow?.happyDOM.close();
    browserWindow = null;
  });

  it("lets a tech keep only their own files, lets office see the shop, and lets another shop do neither", async () => {
    const techPath = `${shop!.orgId}/${shop!.techUser}/exp-tech-abcd.jpg`;
    const officePath = `${shop!.orgId}/${shop!.officeUser}/exp-office-abcd.jpg`;
    const otherPath = `${shop!.orgId}/${shop!.otherTech}/exp-other-abcd.jpg`;

    const techInsert = asUserTry(
      shop!.techUser,
      `insert into storage.objects (bucket_id, name) values ('expense-receipts', ${sqlLiteral(techPath)});`,
    );
    assert.equal(techInsert.ok, true, techInsert.out);

    const techOtherFolder = asUserTry(
      shop!.techUser,
      `insert into storage.objects (bucket_id, name) values ('expense-receipts', ${sqlLiteral(officePath)});`,
    );
    assert.equal(techOtherFolder.ok, false);

    const officeInsert = asUserTry(
      shop!.officeUser,
      `insert into storage.objects (bucket_id, name) values ('expense-receipts', ${sqlLiteral(officePath)});`,
    );
    assert.equal(officeInsert.ok, true, officeInsert.out);

    const techSeesOwn = asUser(
      shop!.techUser,
      `select count(*) from storage.objects where bucket_id = 'expense-receipts' and name = ${sqlLiteral(techPath)};`,
    );
    assert.equal(techSeesOwn, "1");
    const techSeesOffice = asUser(
      shop!.techUser,
      `select count(*) from storage.objects where bucket_id = 'expense-receipts' and name = ${sqlLiteral(officePath)};`,
    );
    assert.equal(techSeesOffice, "0");

    const officeSees = asUser(
      shop!.officeUser,
      `select count(*) from storage.objects where bucket_id = 'expense-receipts' and name in (${sqlLiteral(techPath)}, ${sqlLiteral(officePath)});`,
    );
    assert.equal(officeSees, "2");

    const outsider = asUserTry(
      shop!.otherOffice,
      `select count(*) from storage.objects where bucket_id = 'expense-receipts' and name = ${sqlLiteral(techPath)};`,
    );
    assert.equal(outsider.ok, true);
    assert.equal(outsider.out.trim().split("\n").pop(), "0");
    const outsiderInsert = asUserTry(
      shop!.otherTech,
      `insert into storage.objects (bucket_id, name) values ('expense-receipts', ${sqlLiteral(otherPath)});`,
    );
    assert.equal(outsiderInsert.ok, false);

    setWorkspaceStateForTests({
      ready: true,
      orgId: shop!.orgId,
      orgSlug: "receipt-shop",
      userId: shop!.techUser,
      membershipRole: "tech",
      members: [
        {
          id: shop!.techMember,
          fullName: "Alex Rivera",
          authUserId: shop!.techUser,
        } as never,
      ],
    });
    const hide = { hide: false };
    installRemote(shop!.techUser, hide);
    const saved = await createExpense({
      id: "exp-tech-save",
      vendor: "Fuel stop",
      expenseDate: "2026-12-20",
      totalCents: 4200,
      notes: "van",
    });
    assert.equal(saved.createdByName, "Alex Rivera");
    await ensureExpensesHydrated();
    assert.equal(hide.hide, true);
    await updateExpense("exp-tech-save", { notes: "filters", totalCents: 1 });
    const techTotal = runSql(
      `select total_cents from public.expenses where id = 'exp-tech-save';`,
    );
    assert.equal(techTotal, "4200");
    const techNotes = runSql(
      `select notes from public.expenses where id = 'exp-tech-save';`,
    );
    assert.equal(techNotes, "filters");

    setWorkspaceStateForTests({
      userId: shop!.officeUser,
      membershipRole: "office",
    });
    installRemote(shop!.officeUser);
    await ensureExpensesHydrated();
    await updateExpense("exp-tech-save", { totalCents: 5100, vendor: "Fuel stop" });
    const officeTotal = runSql(
      `select total_cents from public.expenses where id = 'exp-tech-save';`,
    );
    assert.equal(officeTotal, "5100");
  });
});
