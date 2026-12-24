import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  authPathWithInvite,
  classifySignupResult,
  CONFIRM_EMAIL_SIGNUP_MESSAGE,
  EXISTING_ACCOUNT_SIGNUP_MESSAGE,
  resolveInviteToken,
} from "./signup-outcome.ts";

describe("classifySignupResult", () => {
  it("treats a returned session as a completed signup", () => {
    assert.deepEqual(
      classifySignupResult({
        session: { access_token: "tok" },
        user: { identities: [{ id: "email" }] },
      }),
      { kind: "session" },
    );
  });

  it("does not treat an existing-account signup as a confirmation email", () => {
    // Old UI: any missing session meant "Confirm email is still ON" and
    // "confirm the email once", even though Auth sent nothing.
    const outcome = classifySignupResult({
      session: null,
      user: { identities: [] },
    });
    assert.deepEqual(outcome, { kind: "existing_account" });
    assert.notEqual(outcome.kind, "confirm_email");
    assert.match(EXISTING_ACCOUNT_SIGNUP_MESSAGE, /already has an account/i);
    assert.match(EXISTING_ACCOUNT_SIGNUP_MESSAGE, /No confirmation email/i);
    assert.doesNotMatch(
      EXISTING_ACCOUNT_SIGNUP_MESSAGE,
      /confirm the email once/i,
    );
  });

  it("asks a new unconfirmed user to check email", () => {
    assert.deepEqual(
      classifySignupResult({
        session: null,
        user: { identities: [{ id: "email" }] },
      }),
      { kind: "confirm_email" },
    );
    assert.match(CONFIRM_EMAIL_SIGNUP_MESSAGE, /confirmation link/i);
  });

  it("treats a missing user or identities list as an existing account", () => {
    assert.deepEqual(classifySignupResult({ session: null, user: null }), {
      kind: "existing_account",
    });
    assert.deepEqual(
      classifySignupResult({ session: null, user: { identities: null } }),
      { kind: "existing_account" },
    );
  });
});

describe("invite handoff", () => {
  it("keeps the invite token on the sign-in link", () => {
    assert.equal(authPathWithInvite("/login", "abc123"), "/login?invite=abc123");
    assert.equal(authPathWithInvite("/signup", ""), "/signup");
  });

  it("does not drop a stashed invite when login has no query token", () => {
    assert.equal(resolveInviteToken("", "stashed-token"), "stashed-token");
    assert.equal(resolveInviteToken("from-url", "stashed-token"), "from-url");
    assert.equal(resolveInviteToken(null, null), null);
  });
});
