"use client";

import Link from "next/link";
import {
  deniedCopy,
  membershipRoleLabel,
  type Capability,
  type MembershipRole,
} from "@/lib/permissions";

export function AccessDenied({
  capability,
  role,
  homeHref = "/",
}: {
  capability: Capability;
  role: MembershipRole | null;
  homeHref?: string;
}) {
  const copy = deniedCopy(capability);
  return (
    <div className="profile-page settings-page is-ready access-denied-page">
      <section className="panel settings-panel empty-state access-denied">
        <p className="section-kicker">Access</p>
        <h2>{copy.title}</h2>
        <p>{copy.body}</p>
        <p className="access-denied-role">
          Signed in as{" "}
          <strong>{membershipRoleLabel(role)}</strong>
          {role ? ` (${role})` : ""}.
        </p>
        <div className="hero-actions" style={{ marginTop: "1.25rem" }}>
          <Link href={homeHref} className="btn btn-primary">
            Back to home
          </Link>
          <Link href="/profile" className="btn btn-ghost">
            Profile
          </Link>
        </div>
      </section>
    </div>
  );
}
