import { Suspense } from "react";
import { NewJobClient } from "@/components/schedule/NewJobClient";

export default function NewJobPage() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <NewJobClient />
    </Suspense>
  );
}
