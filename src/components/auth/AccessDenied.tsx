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
  title,
  body,
}: {
  capability: Capability;
  role: MembershipRole | null;
  homeHref?: string;
  title?: string;
  body?: string;
}) {
  const copy = deniedCopy(capability);
  const heading = title ?? copy.title;
  const detail = body ?? copy.body;
  return (
    <div className="profile-page settings-page is-ready access-denied-page">
      <section className="panel settings-panel empty-state access-denied">
        <h2>{heading}</h2>
        <p>{detail}</p>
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
