/**
 * Twilio request signatures (X-Twilio-Signature).
 * HMAC-SHA1 of the full URL plus sorted POST names and values, keyed by the
 * auth token, then Base64. https://www.twilio.com/docs/usage/security
 */

import { createHmac, timingSafeEqual } from "crypto";

export function twilioSignaturePayload(
  url: string,
  params: Record<string, string>,
): string {
  const names = Object.keys(params).sort();
  let payload = url;
  for (const name of names) {
    payload += name + params[name];
  }
  return payload;
}

export function computeTwilioSignature(
  url: string,
  params: Record<string, string>,
  authToken: string,
): string {
  return createHmac("sha1", authToken)
    .update(twilioSignaturePayload(url, params), "utf8")
    .digest("base64");
}

export function verifyTwilioSignature(input: {
  url: string;
  params: Record<string, string>;
  signature: string | null | undefined;
  authToken: string;
}): boolean {
  const given = input.signature?.trim() ?? "";
  const token = input.authToken.trim();
  if (!given || !token || !input.url) return false;

  const expected = computeTwilioSignature(input.url, input.params, token);
  const expectedBuf = Buffer.from(expected);
  const givenBuf = Buffer.from(given);
  if (expectedBuf.length !== givenBuf.length) return false;
  return timingSafeEqual(expectedBuf, givenBuf);
}

/** Parse an application/x-www-form-urlencoded body into a flat param map. */
export function twilioFormParams(body: string): Record<string, string> {
  const params: Record<string, string> = {};
  const search = new URLSearchParams(body);
  for (const [name, value] of search.entries()) {
    params[name] = value;
  }
  return params;
}
