import { Suspense } from "react";
import { ChecklistEditor } from "@/components/checklists/ChecklistEditor";

export default function NewChecklistRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <ChecklistEditor />
    </Suspense>
  );
}
