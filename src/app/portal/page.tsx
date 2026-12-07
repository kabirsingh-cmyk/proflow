import { Suspense } from "react";
import { PortalHome } from "@/components/portal/PortalHome";

export default function PortalPage() {
  return (
    <Suspense fallback={<div className="portal-panel">Loading portal…</div>}>
      <PortalHome />
    </Suspense>
  );
}
