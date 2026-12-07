import { Suspense } from "react";
import { PortalJobsList } from "@/components/portal/PortalJobs";

export default function PortalJobsPage() {
  return (
    <Suspense fallback={<div className="portal-panel">Loading jobs…</div>}>
      <PortalJobsList />
    </Suspense>
  );
}
