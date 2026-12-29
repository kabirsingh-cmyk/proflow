import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";

type Row = Record<string, unknown>;
const job: Row = {};
const customer: Row = {};
const claims = new Set<string>();

function from(table: string) {
  const rows: Record<string, Row[]> = {
    organization_members: [{ role: "owner" }],
    jobs_no_prices: [job],
    customers_no_prices: [customer],
    organizations_no_prices: [{ name: "Shop", settings: { proflowSendsCustomerMessages: true } }],
  };
  const found = rows[table] ?? [];
  const builder: Record<string, unknown> = {};
  builder.select = () => builder;
  builder.eq = () => builder;
  builder.maybeSingle = async () => ({ data: found[0] ?? null, error: null });
  builder.then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve({ data: found, error: null }).then(resolve);
  return builder;
}

const client = {
  auth: { getUser: async () => ({ data: { user: { id: "user-1" } } }) },
  from,
  rpc: async (name: string, args: Row) => {
    if (name === "org_can_send_customer_messages") return { data: true, error: null };
    if (name === "claim_email_send" || name === "claim_sms_send") {
      const key = `${name}:${args.p_kind}:${args.p_entity_id}:${args.p_variant}`;
      if (claims.has(key)) return { data: null, error: null };
      claims.add(key);
      return { data: key, error: null };
    }
    if (name.startsWith("consume_org_")) return { data: { allowed: true, event_id: "e1" }, error: null };
    return { data: null, error: null };
  },
};

mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => client } });
mock.module("@/lib/twilio/delivery", {
  namedExports: { sendTrackedTwilioSms: async () => ({ ok: true, id: "sms-1" }) },
});

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
process.env.TWILIO_ACCOUNT_SID = "AC-test";
process.env.TWILIO_AUTH_TOKEN = "token-test";
process.env.TWILIO_FROM_NUMBER = "+14155550100";
delete process.env.RESEND_API_KEY;

const email = await import("../../app/api/notify/email/route.ts");
const sms = await import("../../app/api/notify/sms/route.ts");

async function send(route: { POST: (request: Request) => Promise<Response> }) {
  const response = await route.POST(
    new Request("http://localhost/api/notify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "en_route", entityId: "job-1" }),
    }),
  );
  return (await response.json()) as { ok: boolean; reason?: string; error?: string };
}

describe("on my way on the server", () => {
  beforeEach(() => {
    claims.clear();
    Object.assign(job, {
      id: "job-1", organization_id: "org-1", kind: "job", title: "No cooling",
      customer_id: "cus-1", status: "en_route", date: "2027-01-04", current_visit_index: 1,
    });
    Object.assign(customer, {
      id: "cus-1", organization_id: "org-1", first_name: "Li", email: "li@chen.test",
      phone: "4155550100", contact_preference: "text",
    });
  });

  for (const [name, route] of [["email", email], ["text", sms]] as const) {
    it(`sends one ${name} per visit and day`, async () => {
      const first = await send(route);
      assert.equal(first.ok, true, first.error);
      assert.equal((await send(route)).reason, "already_sent");
      job.current_visit_index = 2;
      const second = await send(route);
      assert.equal(second.ok, true, second.error);
      assert.equal((await send(route)).reason, "already_sent");
    });
  }
});
