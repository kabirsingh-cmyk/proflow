import { redirect } from "next/navigation";
import { timePageRedirect } from "@/lib/time-page";

export default async function TimeRoute({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect(timePageRedirect(await searchParams));
}
