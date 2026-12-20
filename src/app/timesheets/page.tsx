import { redirect } from "next/navigation";
import { timesheetsRedirect } from "@/lib/time-page";

export default async function TimesheetsRoute({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect(timesheetsRedirect(await searchParams));
}
