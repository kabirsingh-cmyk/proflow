import { redirect } from "next/navigation";
import { todayIsoDate } from "@/lib/schedule";

/**
 * Legacy / deep-link: Dispatch was a left-nav twin of Schedule.
 * Board lives at Schedule → view=dispatch.
 */
export default async function DispatchRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    if (value == null) continue;
    if (Array.isArray(value)) {
      for (const v of value) params.append(key, v);
    } else {
      params.set(key, value);
    }
  }
  if (!params.has("view")) params.set("view", "dispatch");
  if (!params.has("date")) params.set("date", todayIsoDate());
  redirect(`/schedule?${params.toString()}`);
}
