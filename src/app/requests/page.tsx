import { Suspense } from "react";
import { RequestsPage } from "@/components/requests/RequestsPage";

export default function RequestsRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <RequestsPage />
    </Suspense>
  );
}
