import { redirect } from "next/navigation";
import { itemsRedirect } from "@/lib/inventory-page";

export default async function ItemsRoute({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect(itemsRedirect(await searchParams));
}
