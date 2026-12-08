"use client";

import Link from "next/link";
import { exitSupportAction } from "@/lib/god/actions";

export function SupportEnterBanner({
  orgName,
  orgSlug,
}: {
  orgName: string;
  orgSlug: string;
}) {
  return (
    <div className="support-enter-banner" role="status">
      <div className="support-enter-copy">
        <strong>Support mode</strong>
        <span>
          Entered as <em>{orgName}</em> <code>{orgSlug}</code> — audited platform
          session
        </span>
      </div>
      <div className="support-enter-actions">
        <Link href="/god" className="btn btn-ghost">
          God console
        </Link>
        <form action={exitSupportAction}>
          <button type="submit" className="btn btn-primary">
            Exit support
          </button>
        </form>
      </div>
    </div>
  );
}
