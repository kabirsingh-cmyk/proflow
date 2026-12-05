import { Suspense } from "react";
import { ChecklistsPage } from "@/components/checklists/ChecklistsPage";

export default function ChecklistsRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <ChecklistsPage />
    </Suspense>
  );
}
