import { redirect } from "next/navigation";
import { inventoryRedirect } from "@/lib/items-page";

export default async function InventoryRoute({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect(inventoryRedirect(await searchParams));
}
