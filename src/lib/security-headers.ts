/**
 * Response headers for every route. CSP is omitted: a policy tight enough
 * to help would need per-request nonces, and a static policy would break
 * Next.js inline scripts, Supabase, Stripe Checkout redirects, or Google Maps.
 */
export const SECURITY_HEADERS: ReadonlyArray<{ key: string; value: string }> = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(self), geolocation=(self), payment=(), usb=()",
  },
];
