import { Suspense } from "react";
import { InsightsRedirect } from "@/components/insights/InsightsRedirect";

export default function InsightsRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <InsightsRedirect />
    </Suspense>
  );
}
