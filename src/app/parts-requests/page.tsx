import { redirect } from "next/navigation";
import { partsRequestsRedirect } from "@/lib/nav-moves";

export default async function PartsRequestsRoute({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect(partsRequestsRedirect(await searchParams));
}
