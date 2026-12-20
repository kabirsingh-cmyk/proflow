import { Suspense } from "react";
import { InsightsPage } from "@/components/insights/InsightsPage";

export default function InsightsRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <InsightsPage />
    </Suspense>
  );
}
