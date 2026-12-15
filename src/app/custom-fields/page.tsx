import { Suspense } from "react";
import { CustomFieldsPage } from "@/components/custom-fields/CustomFieldsPage";

export default function CustomFieldsRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <CustomFieldsPage />
    </Suspense>
  );
}
