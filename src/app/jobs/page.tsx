import { Suspense } from "react";
import { JobsBoardPage } from "@/components/schedule/JobsBoardPage";

export default function JobsPage() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <JobsBoardPage />
    </Suspense>
  );
}
