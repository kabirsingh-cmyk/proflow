import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  emailKindRequiresMessagingApproval,
  MESSAGING_NOT_APPROVED_MESSAGE,
  orgCanSendCustomerMessages,
  orgMessagingStateAllowsSend,
  type MessagingApprovalClient,
} from "./customer-message-approval.ts";

function clientFor(state: {
  approved: boolean;
  paid: boolean;
  subscription: boolean;
}): { client: MessagingApprovalClient; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    client: {
      async rpc(fn, args) {
        calls.push(fn);
        assert.equal(fn, "org_can_send_customer_messages");
        assert.equal(args?.p_org, "org-a");
        const allowed = orgMessagingStateAllowsSend({
          approved: state.approved,
          paid: state.paid && state.subscription,
        });
        return { data: allowed, error: null };
      },
    },
  };
}

describe("customer message approval", () => {
  it("blocks an unapproved org with no subscription", async () => {
    assert.equal(
      orgMessagingStateAllowsSend({ approved: false, paid: false }),
      false,
    );
    const { client } = clientFor({
      approved: false,
      paid: false,
      subscription: false,
    });
    const result = await orgCanSendCustomerMessages(client, "org-a");
    assert.deepEqual(result, { allowed: false });
    assert.equal(
      MESSAGING_NOT_APPROVED_MESSAGE,
      "Customer messages are turned off until your account is approved — contact support.",
    );
  });

  it("allows an approved org", async () => {
    const { client } = clientFor({
      approved: true,
      paid: false,
      subscription: false,
    });
    const result = await orgCanSendCustomerMessages(client, "org-a");
    assert.deepEqual(result, { allowed: true });
  });

  it("allows a paid org", async () => {
    const { client } = clientFor({
      approved: false,
      paid: true,
      subscription: true,
    });
    const result = await orgCanSendCustomerMessages(client, "org-a");
    assert.deepEqual(result, { allowed: true });
  });

  it("allows team invites without treating them as customer mail", () => {
    assert.equal(emailKindRequiresMessagingApproval("team_invite"), false);
    assert.equal(emailKindRequiresMessagingApproval("invoice_sent"), true);
    assert.equal(emailKindRequiresMessagingApproval("visit_reminder"), true);
  });
});
