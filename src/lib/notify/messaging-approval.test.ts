import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  isMessagingNotApproved,
  MESSAGING_NOT_APPROVED_MESSAGE,
  orgCanSendCustomerMessages,
} from "./messaging-approval.ts";

const invoiceSendRoute = readFileSync(
  new URL("../../app/api/invoices/[id]/send/route.ts", import.meta.url),
  "utf8",
);
const serviceReportSendRoute = readFileSync(
  new URL(
    "../../app/api/jobs/[id]/service-report/send/route.ts",
    import.meta.url,
  ),
  "utf8",
);

const migration = readFileSync(
  new URL(
    "../../../supabase/migrations/20270104030000_sms_variant_claim_and_messaging_approval.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("customer messaging approval", () => {
  it("blocks an unapproved org with no subscription", () => {
    assert.equal(
      orgCanSendCustomerMessages({
        approved: false,
        subscriptionStatus: null,
        stripeSubscriptionId: null,
      }),
      false,
    );
    assert.equal(
      orgCanSendCustomerMessages({
        approved: false,
        subscriptionStatus: "none",
        stripeSubscriptionId: null,
      }),
      false,
    );
  });

  it("allows an approved org", () => {
    assert.equal(
      orgCanSendCustomerMessages({
        approved: true,
        subscriptionStatus: null,
        stripeSubscriptionId: null,
      }),
      true,
    );
  });

  it("allows a paid org", () => {
    for (const status of ["active", "trialing", "past_due"]) {
      assert.equal(
        orgCanSendCustomerMessages({
          approved: false,
          subscriptionStatus: status,
          stripeSubscriptionId: "sub_123",
        }),
        true,
      );
    }
    assert.equal(
      orgCanSendCustomerMessages({
        approved: false,
        subscriptionStatus: "active",
        stripeSubscriptionId: null,
      }),
      false,
    );
    assert.equal(
      orgCanSendCustomerMessages({
        approved: false,
        subscriptionStatus: "canceled",
        stripeSubscriptionId: "sub_123",
      }),
      false,
    );
  });

  it("keeps the office-facing approval message exact", () => {
    assert.equal(
      MESSAGING_NOT_APPROVED_MESSAGE,
      "Customer messages are turned off until your account is approved — contact support.",
    );
    assert.equal(isMessagingNotApproved("messaging_not_approved"), true);
    assert.equal(
      isMessagingNotApproved(MESSAGING_NOT_APPROVED_MESSAGE),
      true,
    );
  });

  it("checks approval on invoice and service-report sends for email and text", () => {
    for (const route of [invoiceSendRoute, serviceReportSendRoute]) {
      assert.match(route, /checkOrgCanSendCustomerMessages/);
      assert.match(route, /MESSAGING_NOT_APPROVED_MESSAGE/);
      assert.doesNotMatch(
        route,
        /if \(channel === "sms"\) \{\s*const approval = await checkOrgCanSendCustomerMessages/,
      );
    }
  });
});

describe("messaging approval migration", () => {
  it("defines the approval table and paid-or-approved function", () => {
    assert.match(migration, /create table if not exists public\.organization_messaging_approvals/);
    assert.match(migration, /enable row level security/);
    assert.match(
      migration,
      /revoke all on table public\.organization_messaging_approvals from public, anon, authenticated/,
    );
    assert.doesNotMatch(
      migration,
      /grant (insert|update|insert, update) on table public\.organization_messaging_approvals to authenticated/,
    );
    assert.match(migration, /org_can_send_customer_messages/);
    assert.match(migration, /security definer/);
    assert.match(migration, /status in \('active', 'trialing', 'past_due'\)/);
    assert.match(migration, /stripe_subscription_id is not null/);
    assert.doesNotMatch(migration, /organizations\.settings/);
  });

  it("approves the named existing orgs and looks up QBO Push Test Co by name", () => {
    assert.match(migration, /30dbf51e-55d1-460d-9546-6254ee570fd8/);
    assert.match(migration, /30ef10f4-6de2-4cb3-9141-921d3339e9ef/);
    assert.match(migration, /o\.name = 'QBO Push Test Co'/);
  });

  it("includes the en_route variant in the daily claim key", () => {
    assert.match(
      migration,
      /unique \(organization_id, kind, entity_id, variant, day\)/,
    );
    assert.match(migration, /kind in \('visit_reminder', 'en_route', 'invoice_due'\)/);
    assert.match(migration, /late_update/);
  });

  it("lets office look up an invite token by invite id", () => {
    assert.match(migration, /p_invite_id uuid default null/);
    assert.match(migration, /i\.id = p_invite_id/);
    assert.match(migration, /current_user_is_office_or_above/);
  });
});
