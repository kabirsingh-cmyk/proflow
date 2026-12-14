/**
 * Verify Resend (Svix) webhook signatures without adding the svix package.
 * Secret format: whsec_<base64>. Signed content: `${id}.${timestamp}.${body}`.
 */

import { createHmac, timingSafeEqual } from "crypto";

export type SvixHeaders = {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
};

function decodeSecret(secret: string): Buffer {
  const trimmed = secret.trim();
  const b64 = trimmed.startsWith("whsec_") ? trimmed.slice("whsec_".length) : trimmed;
  return Buffer.from(b64, "base64");
}

function parseSignatures(header: string): Buffer[] {
  const out: Buffer[] = [];
  for (const part of header.trim().split(/\s+/)) {
    const [, value] = part.split(",", 2);
    if (!value) continue;
    try {
      out.push(Buffer.from(value, "base64"));
    } catch {
      // ignore malformed
    }
  }
  return out;
}

/**
 * Returns true when the raw body matches a v1 Svix signature.
 * Rejects timestamps older/newer than ±5 minutes (replay window).
 */
export function verifyResendWebhook(
  body: string,
  headers: SvixHeaders,
  secret: string,
): boolean {
  const id = headers.id?.trim();
  const timestamp = headers.timestamp?.trim();
  const signatureHeader = headers.signature?.trim();
  if (!id || !timestamp || !signatureHeader) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  const skewSec = Math.abs(Date.now() / 1000 - ts);
  if (skewSec > 5 * 60) return false;

  let key: Buffer;
  try {
    key = decodeSecret(secret);
  } catch {
    return false;
  }
  if (!key.length) return false;

  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${body}`)
    .digest();

  for (const given of parseSignatures(signatureHeader)) {
    if (
      given.length === expected.length &&
      timingSafeEqual(given, expected)
    ) {
      return true;
    }
  }
  return false;
}
