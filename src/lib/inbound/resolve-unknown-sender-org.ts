/**
 * Bug #38 / #12: route unknown senders only via a clear signal
 * (unique non-public work-domain → one org). Never fall back to
 * "the only org that has reply tokens" — that steals spam into
 * that shop's Exception desk and mis-counts orgs under a row limit.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/** Consumer inboxes — domain match is too ambiguous to route on. */
export const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
]);

export type UnknownSenderOrgResolution = {
  organizationId: string;
  reason: "unknown_sender";
};

/**
 * Resolve an org for a sender not on any customer list.
 * Returns a unique work-domain match only; otherwise null (caller
 * must not open an Exception card — message stays unrouted).
 */
export async function resolveUnknownSenderOrg(
  sb: SupabaseClient,
  fromEmail: string,
): Promise<UnknownSenderOrgResolution | null> {
  const email = fromEmail.trim().toLowerCase();
  const domain = email.includes("@") ? email.split("@").pop() || "" : "";
  if (!domain || PUBLIC_EMAIL_DOMAINS.has(domain)) {
    console.warn("[inbound] unknown sender — no clear org signal", {
      fromEmail: email,
      reason: domain ? "public_email_domain" : "missing_domain",
    });
    return null;
  }

  const { data: domainHits, error } = await sb
    .from("customers")
    .select("organization_id")
    .ilike("email", `%@${domain}`);
  if (error) {
    console.error("[inbound] domain org lookup", error.message);
    return null;
  }

  const orgIds = [
    ...new Set(
      (domainHits ?? [])
        .map((c) =>
          typeof c.organization_id === "string" ? c.organization_id : "",
        )
        .filter(Boolean),
    ),
  ];

  if (orgIds.length === 1) {
    return { organizationId: orgIds[0]!, reason: "unknown_sender" };
  }

  console.warn("[inbound] unknown sender — cannot pick org", {
    fromEmail: email,
    domain,
    inboundOrgCount: orgIds.length,
  });
  return null;
}
