import { Suspense } from "react";
import { ActivityPage } from "@/components/activity/ActivityPage";

export default function ActivityRoute() {
  return (
    <Suspense>
      <ActivityPage />
    </Suspense>
  );
}
