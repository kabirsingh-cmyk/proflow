import { redirect } from "next/navigation";
import { inventoryHref } from "@/lib/inventory-page";

export default async function PartsRequestsRoute({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect(inventoryHref("parts", await searchParams));
}
