import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { safeInternalPath } from "./safe-path.ts";
import {
  authPathWithInvite,
  classifySignupResult,
  CONFIRM_EMAIL_SIGNUP_MESSAGE,
  confirmationCallbackUrl,
  confirmationNextPath,
  confirmationResendUrl,
  EXISTING_ACCOUNT_SIGNUP_MESSAGE,
  EMAIL_CONFIRMED_SIGNIN_MESSAGE,
  inviteTokenFromNextPath,
  loginPathAfterConfirmFailure,
  loginPathAfterEmailConfirmed,
  parseConfirmHash,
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
    assert.match(CONFIRM_EMAIL_SIGNUP_MESSAGE, /resend/i);
  });

  it("does not treat a missing identities list as an existing account", () => {
    assert.deepEqual(
      classifySignupResult({
        session: null,
        user: { identities: null },
      }),
      { kind: "confirm_email" },
    );
  });

  it("treats a missing user as an existing account", () => {
    assert.deepEqual(classifySignupResult({ session: null, user: null }), {
      kind: "existing_account",
    });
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

describe("confirmation redirects", () => {
  it("sends confirmation links through the auth callback and keeps the invite", () => {
    assert.equal(confirmationNextPath(null), "/");
    assert.equal(
      confirmationNextPath("invite token"),
      "/signup?invite=invite%20token",
    );
    assert.equal(
      confirmationCallbackUrl("https://www.jobsflow.io", "abc"),
      "https://www.jobsflow.io/auth/callback?next=%2Fsignup%3Finvite%3Dabc",
    );
    assert.equal(
      confirmationResendUrl("https://www.jobsflow.io", "abc"),
      "https://www.jobsflow.io/auth/confirm?next=%2Fsignup%3Finvite%3Dabc",
    );
  });

  it("rejects open redirects and keeps the invite after a failed confirm", () => {
    assert.equal(safeInternalPath("https://evil.example"), "/");
    assert.equal(safeInternalPath("//evil.example"), "/");
    assert.equal(
      inviteTokenFromNextPath("/signup?invite=abc123"),
      "abc123",
    );
    assert.equal(
      loginPathAfterConfirmFailure("/signup?invite=abc123"),
      "/login?error=confirm&invite=abc123&next=%2Fsignup%3Finvite%3Dabc123",
    );
  });

  it("sends a success hash to sign-in with the confirmed message and invite", () => {
    assert.deepEqual(parseConfirmHash("#access_token=tok&type=signup"), {
      kind: "success",
    });
    assert.deepEqual(
      parseConfirmHash(
        "#error=access_denied&error_description=Email+link+is+invalid+or+has+expired",
      ),
      { kind: "error", message: "That confirmation link expired. Resend the confirmation email." },
    );
    const path = loginPathAfterEmailConfirmed("/signup?invite=abc123");
    assert.match(path, /^\/login\?/);
    assert.match(decodeURIComponent(path), new RegExp(EMAIL_CONFIRMED_SIGNIN_MESSAGE));
    assert.match(path, /invite=abc123/);
  });
});

describe("signup resend affordance", () => {
  it("keeps resend available on the signup form", async () => {
    const { readFile } = await import("node:fs/promises");
    const source = await readFile(
      new URL("../../components/auth/AuthForm.tsx", import.meta.url),
      "utf8",
    );
    // Old UI hid resend until this page session had just created a pending account.
    assert.match(source, /Resend confirmation email/);
    assert.match(source, /Didn't get the email\? Resend confirmation/);
    assert.match(
      source,
      /mode === "signup" \|\| needsConfirmResend \|\| confirmPending/,
    );
  });
});
