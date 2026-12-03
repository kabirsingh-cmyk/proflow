import { Suspense } from "react";
import { SchedulePage } from "@/components/schedule/SchedulePage";

export default function ScheduleRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <SchedulePage />
    </Suspense>
  );
}
