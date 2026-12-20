import { redirect } from "next/navigation";
import { quotesListRedirect } from "@/lib/sales-page";

export default async function QuotesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect(quotesListRedirect(await searchParams));
}
