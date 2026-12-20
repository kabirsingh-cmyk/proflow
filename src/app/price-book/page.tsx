import { redirect } from "next/navigation";
import { priceBookRedirect } from "@/lib/items-page";

export default async function PriceBookRoute({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect(priceBookRedirect(await searchParams));
}
