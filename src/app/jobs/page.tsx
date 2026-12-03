import { Suspense } from "react";
import { JobsList } from "@/components/schedule/JobsList";

export default function JobsPage() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <JobsList />
    </Suspense>
  );
}
