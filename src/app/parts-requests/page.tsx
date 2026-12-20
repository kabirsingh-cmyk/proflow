import { redirect } from "next/navigation";
import { partsRequestsToItems } from "@/lib/items-page";

export default async function PartsRequestsRoute({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect(partsRequestsToItems(await searchParams));
}
