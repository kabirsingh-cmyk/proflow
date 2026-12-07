import { Suspense } from "react";
import { PortalJobDetail } from "@/components/portal/PortalJobDetail";

export default function PortalJobDetailPage() {
  return (
    <Suspense fallback={<div className="portal-panel">Loading job…</div>}>
      <PortalJobDetail />
    </Suspense>
  );
}
