import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inviteRevokeOrgMatches, removeTeamMember } from "./team-remove.ts";

describe("team member removal", () => {
  it("returns 403 for a technician and leaves the target a member", async () => {
    const teamMembers = new Set(["member-admin"]);
    const organizationMembers = new Set(["user-admin"]);
    let deletes = 0;
    let membershipDeletes = 0;

    const result = await removeTeamMember({
      officeOrAbove: false,
      actorUserId: "user-tech",
      memberId: "member-admin",
      loadMember: async () => ({
        id: "member-admin",
        authUserId: "user-admin",
        roleId: "admin",
      }),
      deleteTeamMember: async (memberId) => {
        deletes += 1;
        teamMembers.delete(memberId);
        return [];
      },
      membershipRole: async () => "admin",
      deleteMembership: async (userId) => {
        membershipDeletes += 1;
        organizationMembers.delete(userId);
      },
    });

    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 403);
    assert.equal(deletes, 0);
    assert.equal(membershipDeletes, 0);
    assert.equal(teamMembers.has("member-admin"), true);
    assert.equal(organizationMembers.has("user-admin"), true);
  });

  it("does not drop membership when the roster delete removes no row", async () => {
    const organizationMembers = new Set(["user-tech"]);
    let membershipDeletes = 0;

    const result = await removeTeamMember({
      officeOrAbove: true,
      actorUserId: "user-office",
      memberId: "member-tech",
      loadMember: async () => ({
        id: "member-tech",
        authUserId: "user-tech",
        roleId: "technician",
      }),
      deleteTeamMember: async () => [],
      membershipRole: async () => "technician",
      deleteMembership: async (userId) => {
        membershipDeletes += 1;
        organizationMembers.delete(userId);
      },
    });

    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 403);
    assert.equal(membershipDeletes, 0);
    assert.equal(organizationMembers.has("user-tech"), true);
  });

  it("drops a joined non-owner only after the roster row is deleted", async () => {
    const organizationMembers = new Set(["user-tech"]);
    const result = await removeTeamMember({
      officeOrAbove: true,
      actorUserId: "user-office",
      memberId: "member-tech",
      loadMember: async () => ({
        id: "member-tech",
        authUserId: "user-tech",
        roleId: "technician",
      }),
      deleteTeamMember: async () => ["member-tech"],
      membershipRole: async () => "technician",
      deleteMembership: async (userId) => {
        organizationMembers.delete(userId);
      },
    });

    assert.equal(result.ok, true);
    assert.equal(organizationMembers.has("user-tech"), false);
  });
});

describe("invite revoke workspace", () => {
  it("requires the request workspace to match the first owner or admin workspace", () => {
    assert.equal(inviteRevokeOrgMatches("org-b", "org-a"), false);
    assert.equal(inviteRevokeOrgMatches("org-a", "org-a"), true);
    assert.equal(inviteRevokeOrgMatches("org-a", null), false);
  });
});
