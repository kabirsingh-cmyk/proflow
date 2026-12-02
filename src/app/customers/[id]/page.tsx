import { CustomerDetail } from "@/components/customers/CustomerDetail";
import { DEFAULT_CUSTOMERS } from "@/lib/customers";

export function generateStaticParams() {
  return DEFAULT_CUSTOMERS.map((customer) => ({ id: customer.id }));
}

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CustomerDetail customerId={id} />;
}
