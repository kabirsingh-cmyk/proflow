import { redirect } from "next/navigation";
import { assessmentsListRedirect } from "@/lib/sales-page";

export default async function AssessmentsRoute({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect(assessmentsListRedirect(await searchParams));
}
