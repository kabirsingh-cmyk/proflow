import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  inviteTokenFromRpc,
  readOfficeInviteToken,
  type InviteTokenClient,
} from "./email-invite-token.ts";

describe("office invite token", () => {
  it("reads a member invite through office_invite_link_token", async () => {
    const calls: Array<{ fn: string; args?: Record<string, unknown> }> = [];
    const client: InviteTokenClient = {
      async rpc(fn, args) {
        calls.push({ fn, args });
        return { data: [{ token: "tok-member" }], error: null };
      },
    };
    const result = await readOfficeInviteToken(client, {
      memberId: "mem-1",
      email: "tech@example.com",
    });
    assert.deepEqual(result, { token: "tok-member" });
    assert.deepEqual(calls, [
      {
        fn: "office_invite_link_token",
        args: { p_member_id: "mem-1", p_email: "tech@example.com" },
      },
    ]);
  });

  it("reads an invite id through the invite-id overload", async () => {
    const calls: Array<{ fn: string; args?: Record<string, unknown> }> = [];
    const client: InviteTokenClient = {
      async rpc(fn, args) {
        calls.push({ fn, args });
        return { data: { token: "tok-invite" }, error: null };
      },
    };
    const result = await readOfficeInviteToken(client, {
      inviteId: "11111111-1111-4111-8111-111111111111",
    });
    assert.deepEqual(result, { token: "tok-invite" });
    assert.equal(calls[0]?.args?.p_invite_id, "11111111-1111-4111-8111-111111111111");
    assert.equal(inviteTokenFromRpc([]), null);
  });

  it("adds only the invite-id lookup and does not copy the approval migration", () => {
    const sql = readFileSync(
      new URL(
        "../../../supabase/migrations/20270104030000_office_invite_link_token_by_id.sql",
        import.meta.url,
      ),
      "utf8",
    );
    assert.match(sql, /office_invite_link_token\(p_invite_id uuid\)/);
    assert.doesNotMatch(sql, /organization_messaging_approvals/);
    assert.doesNotMatch(sql, /org_can_send_customer_messages/);
    assert.doesNotMatch(sql, /revoke select on table public\.organization_invites/);
  });
});
