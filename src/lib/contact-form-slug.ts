export const CONTACT_FORM_SLUG_TAKEN =
  "That web address is already taken.";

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
