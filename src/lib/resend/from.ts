import { getResendFromEmail } from "@/lib/resend/env";

/**
 * Per-shop Resend From branding.
 * Envelope mailbox stays on the verified domain from RESEND_FROM_EMAIL;
 * display name comes from the org's company / business name.
 */

const EMAIL_RE = /^[^\s<>]+@[^\s<>]+$/;

/** Pull the bare mailbox from env (`a@b.co` or `Name <a@b.co>`). */
export function parseResendMailbox(
  fromEnv: string | null | undefined,
): string | undefined {
  const trimmed = (fromEnv || "").trim();
  if (!trimmed) return undefined;

  const angled = trimmed.match(/<([^<>]+)>/);
  if (angled) {
    const email = angled[1].trim();
    return EMAIL_RE.test(email) ? email : undefined;
  }

  if (EMAIL_RE.test(trimmed)) return trimmed;

  const loose = trimmed.match(/[^\s<>]+@[^\s<>]+/);
  if (loose && EMAIL_RE.test(loose[0])) return loose[0];
  return undefined;
}

/**
 * Strip characters that break Resend / RFC 5322 display-name parsing.
 * Removes angle brackets and quotes; collapses whitespace.
 */
export function sanitizeResendDisplayName(
  raw: string | null | undefined,
): string {
  if (!raw) return "";
  return raw
    .replace(/[<>]/g, "")
    .replace(/["']/g, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Quote the display name when it contains specials Resend / SMTP expect quoted.
 */
export function formatResendFromHeader(
  displayName: string,
  mailbox: string,
): string {
  const name = sanitizeResendDisplayName(displayName);
  const email = mailbox.trim();
  if (!name) return email;
  // Comma / semicolon / colon / backslash need a quoted string.
  if (/[,;:\\]/.test(name)) {
    const escaped = name.replace(/\\/g, "\\\\");
    return `"${escaped}" <${email}>`;
  }
  return `${name} <${email}>`;
}

export type BuildResendFromOptions = {
  /** Shop / company display name from Profile settings or org. */
  shopDisplayName?: string | null;
  /**
   * Brand used when building a named From and shop name is empty.
   * Default: Jobsflow. Ignored when falling back to raw env.
   */
  fallbackBrand?: string;
  /**
   * When shop name is empty, return env unchanged (today's behavior).
   * Set false to force `{fallbackBrand} <mailbox>` instead.
   */
  preferRawEnvWhenNoShop?: boolean;
};

/**
 * Build Resend `from` for a send.
 * - Shop name present → `{sanitized shop} <mailbox@verified-domain>`
 * - Shop empty → env as today (preferRawEnvWhenNoShop, default), else `Jobsflow <mailbox>`
 * - No env → undefined
 */
export function buildResendFromAddress(
  options: BuildResendFromOptions = {},
): string | undefined {
  const rawEnv = getResendFromEmail();
  if (!rawEnv) return undefined;

  const mailbox = parseResendMailbox(rawEnv);
  if (!mailbox) return undefined;

  const shop = sanitizeResendDisplayName(options.shopDisplayName);
  if (shop) {
    return formatResendFromHeader(shop, mailbox);
  }

  const preferRaw = options.preferRawEnvWhenNoShop !== false;
  if (preferRaw) {
    return rawEnv;
  }

  const brand = sanitizeResendDisplayName(
    options.fallbackBrand || "Jobsflow",
  );
  return formatResendFromHeader(brand || "Jobsflow", mailbox);
}
