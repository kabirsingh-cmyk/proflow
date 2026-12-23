import { Suspense } from "react";
import { PaymentDetail } from "@/components/payments/PaymentDetail";

async function PaymentDetailInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PaymentDetail paymentId={id} />;
}

export default function PaymentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <PaymentDetailInner params={params} />
    </Suspense>
  );
}
