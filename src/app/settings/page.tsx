import { redirect } from "next/navigation";

/**
 * Settings moved to /profile. Keep old Stripe return/refresh links working.
 */
export default async function SettingsRedirectPage({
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
  const query = params.toString();
  const hash = params.has("stripe") ? "#payments" : "";
  redirect(`/profile${query ? `?${query}` : ""}${hash}`);
}
