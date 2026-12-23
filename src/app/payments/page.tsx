import { Suspense } from "react";
import { PaymentsPage } from "@/components/payments/PaymentsPage";

export default function PaymentsRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <PaymentsPage />
    </Suspense>
  );
}
