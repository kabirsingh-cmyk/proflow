import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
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

  it("reads an invite id with a null member id and email", async () => {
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
    assert.deepEqual(calls, [
      {
        fn: "office_invite_link_token",
        args: {
          p_member_id: null,
          p_email: null,
          p_invite_id: "11111111-1111-4111-8111-111111111111",
        },
      },
    ]);
    assert.equal(inviteTokenFromRpc([]), null);
  });

  it("does not add an invite-id overload migration", () => {
    const migrations = new URL("../../../supabase/migrations/", import.meta.url);
    const names = readdirSync(migrations);
    assert.equal(
      names.some((name) => name.includes("office_invite_link_token")),
      false,
    );
    assert.equal(
      existsSync(
        new URL(
          "20270104050000_office_invite_link_token_by_id.sql",
          migrations,
        ),
      ),
      false,
    );
  });
});
