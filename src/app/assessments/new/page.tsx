import { Suspense } from "react";
import { NewAssessmentClient } from "@/components/assessments/NewAssessmentClient";

export default function NewAssessmentRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <NewAssessmentClient />
    </Suspense>
  );
}
