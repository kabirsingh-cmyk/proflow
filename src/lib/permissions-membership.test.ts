import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { joinRequestError, INVITE_REQUIRED_ERROR } from "./auth/join-gate.ts";
import {
  canChangeMembershipRole,
  canRemoveMembership,
  membershipRoleChangeError,
} from "./permissions-membership.ts";
import {
  hidePayFromTechnician,
  hidePayRowsForTechnician,
  TEAM_MEMBER_PUBLIC_COLUMNS,
} from "./team-pay.ts";
import type { TeamMember } from "./team.ts";

const migration = readFileSync(
  new URL(
    "../../supabase/migrations/20270117010000_critical_audit_permissions.sql",
    import.meta.url,
  ),
  "utf8",
);

const payGrantMigration = readFileSync(
  new URL(
    "../../supabase/migrations/20270118010000_team_member_pay_column_grants.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("membership role checks", () => {
  it("lets only an owner change roles", () => {
    assert.equal(canChangeMembershipRole("owner"), true);
    assert.equal(canChangeMembershipRole("admin"), false);
    assert.equal(canChangeMembershipRole("office"), false);
    assert.equal(canChangeMembershipRole("tech"), false);
  });

  it("stops a member from promoting themselves", () => {
    assert.equal(
      membershipRoleChangeError({
        actor: "tech",
        actorUserId: "user-tech",
        targetUserId: "user-tech",
        nextRole: "owner",
      }),
      "Only an owner can change membership roles",
    );
    assert.equal(
      membershipRoleChangeError({
        actor: "owner",
        actorUserId: "user-owner",
        targetUserId: "user-tech",
        nextRole: "admin",
      }),
      null,
    );
  });

  it("lets only an owner remove the owner", () => {
    assert.equal(
      canRemoveMembership({ actor: "tech", target: "owner" }),
      false,
    );
    assert.equal(
      canRemoveMembership({ actor: "admin", target: "owner" }),
      false,
    );
    assert.equal(
      canRemoveMembership({ actor: "owner", target: "owner" }),
      true,
    );
    assert.equal(
      canRemoveMembership({ actor: "office", target: "tech" }),
      true,
    );
  });
});

describe("invite-only join", () => {
  it("refuses a slug join and accepts an invite token", () => {
    assert.equal(
      joinRequestError({ joinSlug: "edwards-hvac" }),
      INVITE_REQUIRED_ERROR,
    );
    assert.equal(joinRequestError({ inviteToken: "inv_123" }), null);
    assert.equal(joinRequestError({}), "Invite is required.");
  });
});

describe("technician pay visibility", () => {
  const member = {
    payType: "hourly",
    payRateCents: 4200,
    payNotes: "Night differential",
  } as TeamMember;

  it("hides pay fields from a technician", () => {
    const hidden = hidePayFromTechnician(member, "tech");
    assert.equal(hidden.payType, "none");
    assert.equal(hidden.payRateCents, null);
    assert.equal(hidden.payNotes, "");
    assert.equal(hidePayRowsForTechnician([member], "office")[0]?.payRateCents, 4200);
  });
});

describe("permission migration", () => {
  it("locks membership writes, closes slug join, and hides pay columns", () => {
    assert.match(migration, /current_user_org_role\(organization_id\) = 'owner'/);
    assert.match(migration, /Only an owner can change membership roles/);
    assert.match(migration, /Only an owner can remove the owner/);
    assert.match(migration, /A member cannot promote themselves/);
    assert.match(migration, /A workspace invite is required/);
    assert.match(
      migration,
      /revoke select \(pay_rate_cents, pay_type, pay_notes\)/,
    );
    assert.match(migration, /team_members_visible/);
    assert.match(migration, /current_user_is_office_or_above/);
  });

  it("revokes table select and grants every team column except pay", () => {
    assert.match(
      payGrantMigration,
      /revoke select on table public\.team_members from public, anon, authenticated/,
    );
    const grant = payGrantMigration.match(
      /grant select \(([\s\S]*?)\) on table public\.team_members to anon, authenticated/,
    );
    assert.ok(grant);
    assert.doesNotMatch(grant[1], /pay_rate_cents|pay_type|pay_notes/);
    assert.match(grant[1], /full_name/);
    assert.match(grant[1], /auth_user_id/);
    const granted = grant[1]
      .split(",")
      .map((column) => column.trim())
      .filter(Boolean);
    assert.deepEqual(granted, TEAM_MEMBER_PUBLIC_COLUMNS.split(", "));
  });
});
