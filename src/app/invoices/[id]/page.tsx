import { Suspense } from "react";
import { InvoiceDetail } from "@/components/invoices/InvoiceDetail";
import { DEFAULT_INVOICES } from "@/lib/invoices";

export function generateStaticParams() {
  return DEFAULT_INVOICES.map((invoice) => ({ id: invoice.id }));
}

async function InvoiceDetailInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <InvoiceDetail invoiceId={id} />;
}

export default function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <InvoiceDetailInner params={params} />
    </Suspense>
  );
}
