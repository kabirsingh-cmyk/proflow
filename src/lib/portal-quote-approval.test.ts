import "./invoice-parts-pr-b-window.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import type { Window } from "happy-dom";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;
const ORG = "org-portal-approval";
const USER = "user-portal";
const browser = (globalThis as unknown as { window: Window & { happyDOM: { close: () => Promise<void> } } }).window;
const scope = globalThis as typeof globalThis & Record<string, unknown>;
const roots: Array<{ unmount: () => void }> = [];

const shop = {
  tables: {} as Record<string, Row[]>,
  writes: [] as string[],
  calls: [] as Row[],
  fail: false,
};

function from(table: string) {
  const filters: Array<(row: Row) => boolean> = [];
  let patch: Row | null = null;
  let single = false;
  const builder: Record<string, unknown> = {};
  const chain = () => builder;
  for (const name of ["select", "gte", "lte", "or", "neq", "is", "not", "range", "like", "order", "limit", "in"]) {
    builder[name] = chain;
  }
  builder.eq = (column: string, value: unknown) => {
    filters.push((row) => String(row[column] ?? "") === String(value));
    return builder;
  };
  builder.update = (payload: Row) => ((patch = payload), builder);
  builder.upsert = builder.insert = () => {
    shop.writes.push(table);
    return builder;
  };
  const execute = async () => {
    const found = (shop.tables[table] ?? []).filter((row) => filters.every((match) => match(row)));
    if (patch) {
      shop.writes.push(table);
      for (const row of found) Object.assign(row, patch, { version: Number(row.version ?? 1) + 1 });
    }
    if (single) return { data: found[0] ? structuredClone(found[0]) : null, error: null };
    return { data: found.map((row) => structuredClone(row)), error: null };
  };
  builder.maybeSingle = async () => ((single = true), execute());
  builder.single = builder.maybeSingle;
  builder.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
    execute().then(resolve, reject);
  return builder;
}

function respond(args: Row): { data: Row | null; error: { message: string; code: string } | null } {
  shop.calls.push(args);
  if (shop.fail) return { data: null, error: { message: "unavailable", code: "XX000" } };
  const row = shop.tables.quotes.find((item) => item.id === args.p_quote_id)!;
  if (args.p_expected_version != null && args.p_expected_version !== row.version) {
    return { data: null, error: { message: "Quote changed", code: "P0001" } };
  }
  let services = row.services as Row[];
  const offered = new Set(services.map((line) => line.tier).filter(Boolean));
  if (args.p_accept && offered.size > 0) {
    const ids = (args.p_selected_service_ids as string[] | null) ?? [];
    const chosen = new Set(
      services.filter((line) => line.tier && ids.includes(String(line.id))).map((line) => line.tier),
    );
    if (chosen.size !== 1) return { data: null, error: { message: "Pick one package", code: "P0001" } };
    const [tier] = [...chosen];
    services = services
      .filter((line) => line.tier == null || line.tier === tier)
      .filter((line) => line.optional !== true || ids.includes(String(line.id)))
      .map((line) => ({ ...line, tier: null }));
  }
  Object.assign(row, {
    status: args.p_accept ? "accepted" : "declined",
    services,
    accepted_at: args.p_accept ? "2026-12-29T20:00:00.000Z" : null,
    declined_at: args.p_accept ? null : "2026-12-29T20:00:00.000Z",
    version: Number(row.version) + 1,
  });
  return { data: structuredClone(row), error: null };
}

const client = {
  auth: { getUser: async () => ({ data: { user: { id: USER } } }) },
  from,
  rpc: async (name: string, args: Row) =>
    name === "portal_respond_to_quote" ? respond(args) : { data: null, error: null },
  channel: () => {
    const channel = { on: () => channel, subscribe: () => channel };
    return channel;
  },
  removeChannel: async () => undefined,
};

mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => client } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => client } });
mock.module("@/lib/change-order-apply", {
  namedExports: {
    changeOrderCreditBlock: async () => null,
    applyApprovedChangeOrder: async () => ({ ok: true }),
  },
});

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";

const store = await import("./workspace/store.ts");
const { emptyCustomer } = await import("./customers.ts");
const { emptyQuote, emptyService, upsertQuote } = await import("./quotes.ts");
const { portalRespondToQuote } = await import("./portal.ts");
const { quoteFromRow, quoteToRow } = await import("./workspace/mappers.ts");
const { rememberServerCopy } = await import("./workspace/save-if-unchanged.ts");
const route = await import("../app/api/quotes/[id]/portal-respond/route.ts");

function psql(args: string[], input?: string) {
  const database = process.env.PGDATABASE || "proflow_mig";
  const all = ["-d", database, ...args];
  return process.env.PGHOST || process.env.PGUSER || process.env.CI
    ? spawnSync("psql", all, { encoding: "utf8", input })
    : spawnSync("sudo", ["-u", "postgres", "psql", ...all], { encoding: "utf8", input });
}

const dbReady =
  psql(["-tAc", "select 1 from pg_proc where proname = 'portal_respond_to_quote' limit 1"]).stdout?.trim() === "1";
if (process.env.CI && !dbReady) {
  throw new Error("Postgres portal quote tests must run in CI and were not skipped.");
}

/** Run checks against the local database as a portal customer, then roll back. */
function checkDatabase(body: string) {
  const sql = `
begin;
create function pg_temp.check(p_label text, p_ok boolean) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FAIL %', p_label; end if;
end $$;
create function pg_temp.reply(p_id text, p_accept boolean, p_ids text[] default null, p_version bigint default null)
returns text language plpgsql as $$
begin
  if p_version is null then
    perform public.portal_respond_to_quote(p_id, p_accept, p_ids);
  else
    perform public.portal_respond_to_quote(p_id, p_accept, p_ids, p_version);
  end if;
  return 'ok';
exception when others then
  return sqlerrm;
end $$;
create function pg_temp.add(p_id text, p_services jsonb) returns void language sql as $$
  insert into public.quotes (id, organization_id, number, customer_id, status, services)
  values (p_id, '00000000-0000-4000-8000-00000000a001', (select count(*) + 1 from public.quotes where customer_id = 'cus-approval'), 'cus-approval', 'sent', p_services);
$$;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000a002', 'portal-approval@example.com'),
  ('00000000-0000-4000-8000-00000000a003', 'portal-other@example.com');
insert into public.organizations (id, name, slug, settings)
values ('00000000-0000-4000-8000-00000000a001', 'Approval Shop', 'approval-shop', '{}');
insert into public.customers (id, organization_id, company_name, auth_user_id)
values ('cus-approval', '00000000-0000-4000-8000-00000000a001', 'Approval Co', '00000000-0000-4000-8000-00000000a002');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000a002","role":"authenticated","aal":"aal1"}', true);
do $body$
declare
  v_plain jsonb := '[{"id":"a","unitCents":100},{"id":"o","unitCents":50,"optional":true}]';
  v_tiers jsonb := '[
    {"id":"s","unitCents":100,"tier":null},
    {"id":"g","unitCents":200,"tier":"good"},
    {"id":"b","unitCents":300,"tier":"better"},
    {"id":"bo","unitCents":40,"tier":"better","optional":true},
    {"id":"t","unitCents":400,"tier":"best"}
  ]';
  v_services jsonb;
begin
${body}
end $body$;
rollback;
`;
  const result = psql(["-q", "-v", "ON_ERROR_STOP=1"], sql);
  assert.equal(result.status, 0, result.stderr);
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 40));
async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

function unmountAll() {
  for (const root of roots.splice(0)) root.unmount();
  document.body.innerHTML = "";
}

function addQuote(id: string, kind: "quote" | "change_order" = "quote") {
  const quote = emptyQuote({
    id,
    number: 1100 + shop.tables.quotes.length,
    customerId: "cus-1",
    siteId: "site-1",
    status: "sent",
    title: "Rooftop service",
    validUntil: "2099-01-01",
    kind,
    jobId: kind === "change_order" ? "job-1" : null,
    changeOrderNumber: kind === "change_order" ? 1 : null,
    services: [emptyService({ id: "line-1", name: "Service", unitCents: 10000 })],
  });
  const row = { ...quoteToRow(quote, ORG), version: 3 };
  shop.tables.quotes.push(row);
  shop.tables.quote_staff.push({ quote_id: id, organization_id: ORG, version: 1 });
  const loaded = quoteFromRow(structuredClone(row));
  rememberServerCopy("quotes", id, 3, quoteToRow(loaded, ORG));
  store.setWorkspaceStateForTests({ quotes: [...store.getWorkspaceState().quotes, loaded] });
  return { row, loaded };
}

const shown = (id: string) => store.getWorkspaceState().quotes.find((quote) => quote.id === id)!;

async function openPortal(id: string) {
  scope.__jobsflowTestNav = { pathname: `/portal/quotes/${id}`, search: "", params: { id } };
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { PortalQuoteDetail } = await import("../components/portal/PortalQuoteDetail.tsx");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  root.render(React.createElement(PortalQuoteDetail));
  await pause();
  const text = () => host.textContent ?? "";
  const click = async (label: string) => {
    const button = [...host.querySelectorAll("button")].find((item) => item.textContent?.includes(label));
    assert.ok(button, `${label} button missing`);
    button.click();
    await pause();
    await store.workspaceWritesSettled();
    await pause();
  };
  return { host, text, click };
}

describe("customer quote approval", () => {
  beforeEach(() => {
    for (const key of ["Event", "CustomEvent", "HTMLElement", "HTMLInputElement", "Node"] as const) {
      scope[key] = browser[key];
    }
    scope.self = browser;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    shop.tables = {
      quotes: [],
      quote_staff: [],
      customers: [{ id: "cus-1", organization_id: ORG, auth_user_id: USER }],
    };
    shop.writes = [];
    shop.calls = [];
    shop.fail = false;
    store.resetWorkspaceSessionForTests();
    store.setWorkspaceClientForTests(client as never);
    store.setWorkspaceStateForTests({
      ready: true,
      orgId: ORG,
      userId: USER,
      portalOnly: true,
      membershipRole: null,
      quotes: [],
      jobs: [],
      invoices: [],
      customers: [{ ...emptyCustomer(), id: "cus-1", companyName: "Approval Co", authUserId: USER }],
    });
    scope.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
      if (url.endsWith("/rpc/portal_respond_to_quote")) {
        const result = respond(JSON.parse(String(init?.body)) as Row);
        return result.error ? json(result.error, 400) : json(result.data);
      }
      const change = /\/api\/quotes\/([^/]+)\/portal-respond$/.exec(url);
      if (change) {
        return route.POST(new Request(`http://localhost${url}`, init), {
          params: Promise.resolve({ id: decodeURIComponent(change[1]) }),
        });
      }
      return json({});
    };
  });

  afterEach(async () => {
    unmountAll();
    await store.workspaceWritesSettled();
    store.resetWorkspaceSessionForTests();
    store.setWorkspaceClientForTests(null);
    browser.localStorage.clear();
  });

  after(() => {
    void browser.happyDOM.close();
    setImmediate(() => process.exit(process.exitCode ?? 0));
  });

  it("answers the quote version the customer is looking at", { skip: !dbReady }, async () => {
    for (const kind of ["quote", "change_order"] as const) {
      const { row } = addQuote(`changed-${kind}`, kind);
      Object.assign(row, {
        services: [emptyService({ id: "line-1", name: "Updated service", unitCents: 12000 })],
        version: 4,
      });
      const view = await openPortal(`changed-${kind}`);
      await view.click("Approve");
      await until(() => /review it again/i.test(view.text()), "the customer was not asked to review again");
      assert.equal(shop.calls.at(-1)?.p_expected_version, 3);
      assert.equal(row.status, "sent");
      assert.equal(shown(`changed-${kind}`).version, 4);
      assert.match(view.text(), /Updated service/);
      await view.click("Approve");
      await until(() => shown(`changed-${kind}`).status === "accepted", "the reviewed quote was not approved");
      assert.equal(shop.calls.at(-1)?.p_expected_version, 4);
      unmountAll();
    }

    checkDatabase(`
  perform pg_temp.check('one reply function with an optional version',
    (select count(*) = 1 and bool_and('p_expected_version' = any (proargnames))
     from pg_proc where proname = 'portal_respond_to_quote'));
  perform pg_temp.check('only signed-in users can reply',
    has_function_privilege('authenticated', 'public.portal_respond_to_quote(text, boolean, text[], bigint)', 'execute')
    and not has_function_privilege('anon', 'public.portal_respond_to_quote(text, boolean, text[], bigint)', 'execute'));
  perform pg_temp.add('q1', v_plain);
  perform pg_temp.check('an older version is refused', pg_temp.reply('q1', true, array['a'], 0) ilike '%quote changed%');
  perform pg_temp.check('an older version cannot decline', pg_temp.reply('q1', false, null, 0) ilike '%quote changed%');
  perform pg_temp.check('a refused reply changes nothing',
    (select status = 'sent' and version = 1 and services = v_plain from public.quotes where id = 'q1'));
  perform pg_temp.check('the current version is accepted', pg_temp.reply('q1', true, array['a'], 1) = 'ok');
  perform pg_temp.check('a closed quote stays closed', pg_temp.reply('q1', true, array['a'], 2) = 'Quote cannot be responded to');
  perform pg_temp.add('q2', v_plain);
  perform pg_temp.check('a reply without a version still works', pg_temp.reply('q2', true, array['a']) = 'ok');
  perform pg_temp.add('q3', v_plain);
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000a003","role":"authenticated","aal":"aal1"}', true);
  perform pg_temp.check('another customer cannot reply', pg_temp.reply('q3', true, array['a'], 1) = 'Quote not found');
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000a002","role":"authenticated","aal":"aal1"}', true);
  insert into auth.mfa_factors (user_id, status) values ('00000000-0000-4000-8000-00000000a002', 'verified');
  perform pg_temp.check('two-step sign-in is still needed', pg_temp.reply('q3', true, array['a'], 1) = 'Quote not found');
`);
  });

  it("keeps only the chosen package on approval", { skip: !dbReady }, () => {
    checkDatabase(`
  perform pg_temp.add('p1', v_tiers);
  perform pg_temp.check('no package is refused', pg_temp.reply('p1', true) <> 'ok');
  perform pg_temp.check('shared lines alone are refused', pg_temp.reply('p1', true, array['s']) <> 'ok');
  perform pg_temp.check('two packages are refused', pg_temp.reply('p1', true, array['s', 'g', 'b']) <> 'ok');
  perform pg_temp.check('a refused package changes nothing',
    (select status = 'sent' and services = v_tiers from public.quotes where id = 'p1'));
  perform pg_temp.check('one package is accepted', pg_temp.reply('p1', true, array['s', 'b']) = 'ok');
  select services into v_services from public.quotes where id = 'p1';
  perform pg_temp.check('shared and chosen lines stay',
    (select array_agg(e->>'id' order by o) from jsonb_array_elements(v_services) with ordinality x(e, o)) = array['s', 'b']);
  perform pg_temp.check('kept lines have no package marker',
    (select bool_and(e->>'tier' is null) from jsonb_array_elements(v_services) e));
  perform pg_temp.add('p2', v_tiers);
  perform pg_temp.check('a chosen optional line stays', pg_temp.reply('p2', true, array['s', 'b', 'bo']) = 'ok');
  perform pg_temp.check('the optional line is kept',
    (select jsonb_array_length(services) = 3 from public.quotes where id = 'p2'));
  perform pg_temp.add('p3', v_tiers);
  perform pg_temp.check('a decline needs no package', pg_temp.reply('p3', false) = 'ok');
  perform pg_temp.add('p4', v_plain);
  perform pg_temp.check('an ordinary quote is accepted', pg_temp.reply('p4', true, array['a']) = 'ok');
  perform pg_temp.check('an unchosen optional line is dropped',
    (select services = '[{"id":"a","unitCents":100}]'::jsonb from public.quotes where id = 'p4'));
  perform pg_temp.add('p5', v_plain);
  perform pg_temp.check('an ordinary quote without a choice is accepted', pg_temp.reply('p5', true) = 'ok');
  perform pg_temp.check('its lines stay as they were', (select services = v_plain from public.quotes where id = 'p5'));
`);
  });

  it("shows a failed reply and reloads a saved one", async () => {
    for (const kind of ["quote", "change_order"] as const) {
      for (const accept of [true, false]) {
        const id = `reply-${kind}-${accept}`;
        const { row, loaded } = addQuote(id, kind);
        const view = await openPortal(id);
        shop.fail = true;
        shop.writes = [];
        await view.click(accept ? "Approve" : "Decline");
        await until(
          () => view.text().includes("We couldn't save your answer. Please try again."),
          "the failed reply was not shown",
        );
        assert.doesNotMatch(view.text(), /approved —|declined|Change order approved/);
        assert.deepEqual(shown(id), loaded);
        assert.deepEqual(shop.writes, []);
        const failed = (await portalRespondToQuote(loaded, accept)) as unknown as { ok?: boolean };
        assert.equal(failed.ok, false);

        shop.fail = false;
        await view.click(accept ? "Approve" : "Decline");
        await until(() => shown(id).status === (accept ? "accepted" : "declined"), "the saved reply was not shown");
        await store.workspaceWritesSettled();
        assert.equal(shown(id).version, row.version);
        assert.deepEqual(shop.writes, []);
        assert.ok(!view.text().includes("We couldn't save your answer."));
        unmountAll();
      }
    }

    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const { loaded } = addQuote("demo");
    store.setWorkspaceStateForTests({ orgId: null, userId: null, portalOnly: false });
    await portalRespondToQuote(loaded, true);
    assert.equal(shown("demo").status, "accepted");
  });

  it("offers only the packages on the quote", async () => {
    const quote = emptyQuote({
      id: "packages",
      number: 1200,
      customerId: "cus-1",
      siteId: "site-1",
      status: "sent",
      validUntil: "2099-01-01",
      services: [
        emptyService({ id: "shared", name: "Diagnostic", unitCents: 9500 }),
        emptyService({ id: "good", name: "Filter service", unitCents: 18500, tier: "good" }),
        emptyService({ id: "best", name: "Full rebuild", unitCents: 42000, tier: "best" }),
      ],
    });
    const row = { ...quoteToRow(quote, ORG), version: 3 };
    shop.tables.quotes.push(row);
    shop.tables.quote_staff.push({ quote_id: quote.id, organization_id: ORG, version: 1 });
    const loaded = quoteFromRow(structuredClone(row));
    rememberServerCopy("quotes", quote.id, 3, quoteToRow(loaded, ORG));
    store.setWorkspaceStateForTests({ quotes: [loaded] });

    const view = await openPortal(quote.id);
    const choices = () =>
      [...view.host.querySelectorAll<HTMLInputElement>('.portal-tier-options input[type="radio"]')].map(
        (input) => input.closest("label")!,
      );
    assert.equal(choices().length, 2);
    assert.deepEqual(
      choices().map((label) => label.querySelector("strong")?.textContent),
      ["Good", "Best"],
    );
    const selected = choices().find((label) => label.querySelector<HTMLInputElement>("input")!.checked);
    assert.equal(selected?.querySelector("strong")?.textContent, "Good");
    assert.doesNotMatch(view.text(), /Better/);
    assert.match(view.text(), /Pick Good or Best/);

    await view.click("Approve");
    await until(() => row.status === "accepted", "the quote was not approved");
    assert.deepEqual(
      (row.services as Row[]).map((line) => line.id),
      ["shared", "good"],
    );
    assert.equal(shown(quote.id).status, "accepted");
  });

  it("prices each package with the ticked optional lines", async () => {
    const quote = emptyQuote({
      id: "package-price",
      number: 1201,
      customerId: "cus-1",
      siteId: "site-1",
      status: "sent",
      validUntil: "2099-01-01",
      taxRateBps: 0,
      services: [
        emptyService({ id: "shared", name: "Diagnostic", unitCents: 10000 }),
        emptyService({ id: "good", name: "Filter service", unitCents: 20000, tier: "good" }),
        emptyService({ id: "coat", name: "Coil coat", unitCents: 5000, optional: true }),
        emptyService({ id: "best", name: "Full rebuild", unitCents: 40000, tier: "best" }),
      ],
    });
    const row = { ...quoteToRow(quote, ORG), version: 3 };
    shop.tables.quotes.push(row);
    shop.tables.quote_staff.push({ quote_id: quote.id, organization_id: ORG, version: 1 });
    const loaded = quoteFromRow(structuredClone(row));
    rememberServerCopy("quotes", quote.id, 3, quoteToRow(loaded, ORG));
    store.setWorkspaceStateForTests({ quotes: [loaded] });

    const view = await openPortal(quote.id);
    const prices = () =>
      Object.fromEntries(
        [...view.host.querySelectorAll(".portal-tier-option")].map((label) => [
          label.querySelector("strong")!.textContent,
          label.querySelector("strong + span")!.textContent,
        ]),
      );
    const total = () => view.host.querySelector(".portal-totals .is-strong dd")!.textContent;
    const tick = async () => {
      view.host.querySelector<HTMLInputElement>(".portal-optional-toggle input")!.click();
      await pause();
    };

    assert.deepEqual(prices(), { Good: "$300.00", Best: "$500.00" });
    assert.equal(total(), "$300.00");
    await tick();
    assert.deepEqual(prices(), { Good: "$350.00", Best: "$550.00" });
    assert.equal(total(), "$350.00");
    await tick();
    assert.deepEqual(prices(), { Good: "$300.00", Best: "$500.00" });
    assert.equal(total(), "$300.00");
  });

  it("keeps an approved quote's price when an older copy saves", async () => {
    store.setWorkspaceStateForTests({ portalOnly: false, membershipRole: "owner" });
    const edits = {
      lines: (quote: ReturnType<typeof emptyQuote>) => ({
        ...quote,
        services: [{ ...quote.services[0], unitCents: 1 }],
      }),
      tax: (quote: ReturnType<typeof emptyQuote>) => ({ ...quote, taxRateBps: 0 }),
      deposit: (quote: ReturnType<typeof emptyQuote>) => ({ ...quote, depositCents: 500 }),
      title: (quote: ReturnType<typeof emptyQuote>) => ({ ...quote, title: "Other title" }),
    };
    for (const [name, edit] of Object.entries(edits)) {
      const { row, loaded } = addQuote(`stale-${name}`);
      Object.assign(row, { status: "accepted", version: 4 });
      const before = structuredClone(row);
      store.setWorkspaceStateForTests({ saveNotice: null });
      upsertQuote(edit(loaded));
      await store.workspaceWritesSettled();
      assert.deepEqual(row, before, `${name} changed after approval`);
      assert.match(store.getWorkspaceState().saveNotice ?? "", /changed by someone else/);
      assert.equal(shown(row.id as string).status, "accepted");
    }

    const { row, loaded } = addQuote("convert");
    Object.assign(row, { status: "accepted", version: 4 });
    store.setWorkspaceStateForTests({ saveNotice: null });
    upsertQuote({ ...loaded, convertedJobId: "job-9" });
    await store.workspaceWritesSettled();
    assert.equal(row.converted_job_id, "job-9");
    assert.equal(row.status, "accepted");
    assert.equal(store.getWorkspaceState().saveNotice, null);
  });
});
