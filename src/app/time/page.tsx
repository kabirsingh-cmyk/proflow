import { Suspense } from "react";
import { TimePage } from "@/components/time/TimePage";

export default function TimeRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <TimePage />
    </Suspense>
  );
}
