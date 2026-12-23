/** Known Intuit OAuth error codes. Anything else is replaced, never echoed. */
const KNOWN_OAUTH_ERRORS = new Set([
  "access_denied",
  "invalid_scope",
  "invalid_request",
  "unauthorized_client",
  "unsupported_response_type",
  "server_error",
  "temporarily_unavailable",
]);

export function quickBooksCallbackErrorCode(raw: string | null): string {
  const value = (raw ?? "").trim().toLowerCase();
  if (KNOWN_OAUTH_ERRORS.has(value)) return value;
  return "oauth_denied";
}
