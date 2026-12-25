export const CONTACT_FORM_SLUG_TAKEN =
  "That web address is already taken.";

/**
 * Lowercased address of a form that is turned on, else null. Never matches
 * more than normalized_contact_form_slug in the database, which backs the
 * unique index: only plain spaces are trimmed, and odd values never match.
 */
export function enabledContactFormSlug(settings: unknown): string | null {
  if (!settings || typeof settings !== "object") return null;
  const { contactFormEnabled, contactFormSlug } = settings as Record<string, unknown>;
  if (contactFormEnabled !== true || typeof contactFormSlug !== "string") return null;
  const slug = contactFormSlug.replace(/^ +| +$/g, "");
  return /^[A-Za-z0-9-]+$/.test(slug) ? slug.toLowerCase() : null;
}

export function contactFormSlugSaveError(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const row = error as { code?: unknown; message?: unknown };
  const message = typeof row.message === "string" ? row.message : "";
  const code = typeof row.code === "string" ? row.code : "";
  if (
    /organizations_contact_form_slug/i.test(message) ||
    (code === "23505" && /contact_form_slug/i.test(message))
  ) {
    return CONTACT_FORM_SLUG_TAKEN;
  }
  return null;
}
