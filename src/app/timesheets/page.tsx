import { Suspense } from "react";
import { TimesheetsPage } from "@/components/timesheets/TimesheetsPage";

export default function TimesheetsRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <TimesheetsPage />
    </Suspense>
  );
}
