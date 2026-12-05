import { Suspense } from "react";
import { InventoryItemDetail } from "@/components/inventory/InventoryItemDetail";
import { DEFAULT_ITEMS } from "@/lib/inventory";

export function generateStaticParams() {
  return DEFAULT_ITEMS.map((item) => ({ id: item.id }));
}

type Props = {
  params: Promise<{ id: string }>;
};

export default async function InventoryItemRoute({ params }: Props) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <InventoryItemDetail itemId={id} />
    </Suspense>
  );
}
