import { Suspense } from "react";
import { PortalAccount } from "@/components/portal/PortalAccount";

export default function PortalAccountPage() {
  return (
    <Suspense fallback={<div className="portal-panel">Loading account…</div>}>
      <PortalAccount />
    </Suspense>
  );
}
