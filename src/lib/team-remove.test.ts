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

  it("does not drop the roster row when access cannot be ended", async () => {
    const teamMembers = new Set(["member-tech"]);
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
      deleteTeamMember: async (memberId) => {
        teamMembers.delete(memberId);
        return [memberId];
      },
      membershipRole: async () => "tech",
      deleteMembership: async () => [],
    });

    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 403);
    assert.equal(teamMembers.has("member-tech"), true);
    assert.equal(organizationMembers.has("user-tech"), true);
  });

  it("ends access before the roster row is deleted", async () => {
    const organizationMembers = new Set(["user-tech"]);
    const order: string[] = [];
    const result = await removeTeamMember({
      officeOrAbove: true,
      actorUserId: "user-office",
      memberId: "member-tech",
      loadMember: async () => ({
        id: "member-tech",
        authUserId: "user-tech",
        roleId: "technician",
      }),
      deleteTeamMember: async () => {
        order.push("roster");
        return ["member-tech"];
      },
      membershipRole: async () => "tech",
      deleteMembership: async (userId) => {
        order.push("access");
        organizationMembers.delete(userId);
        return [userId];
      },
    });

    assert.equal(result.ok, true);
    assert.deepEqual(order, ["access", "roster"]);
    assert.equal(organizationMembers.has("user-tech"), false);
  });

  // The roster row says technician; organization_members holds the real role.
  async function removeAs(
    roles: Record<string, string | null>,
    membershipRole = async (userId: string) => roles[userId] ?? null,
  ) {
    const deleted: string[] = [];
    const run = removeTeamMember({
      officeOrAbove: true,
      actorUserId: "user-actor",
      memberId: "member-target",
      loadMember: async () => ({
        id: "member-target",
        authUserId: "user-target",
        roleId: "technician",
      }),
      deleteTeamMember: async (memberId) => {
        deleted.push(memberId);
        return [memberId];
      },
      membershipRole,
      deleteMembership: async (userId) => {
        deleted.push(userId);
      },
    });
    return { run, deleted };
  }

  it("refuses office removing office staff and deletes nothing", async () => {
    const { run, deleted } = await removeAs({
      "user-actor": "office",
      "user-target": "office",
    });
    const result = await run;
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 403);
    assert.deepEqual(deleted, []);
  });

  it("refuses office removing an admin and deletes nothing", async () => {
    const { run, deleted } = await removeAs({
      "user-actor": "office",
      "user-target": "admin",
    });
    const result = await run;
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 403);
    assert.deepEqual(deleted, []);
  });

  it("refuses removing the owner even when the roster row says otherwise", async () => {
    const { run, deleted } = await removeAs({
      "user-actor": "owner",
      "user-target": "owner",
    });
    assert.equal((await run).ok, false);
    assert.deepEqual(deleted, []);
  });

  it("lets owners and admins remove an admin", async () => {
    for (const actor of ["owner", "admin"]) {
      const { run, deleted } = await removeAs({
        "user-actor": actor,
        "user-target": "admin",
      });
      assert.equal((await run).ok, true);
      assert.deepEqual(deleted, ["user-target", "member-target"]);
    }
  });

  it("deletes nothing when the role lookup fails", async () => {
    const { run, deleted } = await removeAs({}, async () => {
      throw new Error("lookup failed");
    });
    await assert.rejects(run, /lookup failed/);
    assert.deepEqual(deleted, []);
  });
});

describe("invite revoke workspace", () => {
  it("requires the request workspace to match the first owner or admin workspace", () => {
    assert.equal(inviteRevokeOrgMatches("org-b", "org-a"), false);
    assert.equal(inviteRevokeOrgMatches("org-a", "org-a"), true);
    assert.equal(inviteRevokeOrgMatches("org-a", null), false);
  });
});
