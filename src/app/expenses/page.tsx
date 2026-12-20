import { redirect } from "next/navigation";
import { expensesRedirect } from "@/lib/time-page";

export default async function ExpensesRoute({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect(expensesRedirect(await searchParams));
}
