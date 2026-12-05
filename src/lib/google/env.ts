/** Google Places / Maps env — never commit secrets. */

/**
 * Server-only Places/Maps key for Autocomplete + Place Details.
 * Prefer GOOGLE_PLACES_API_KEY. Accepted aliases (same GCP key ok):
 * - GOOGLE_MAPS_API_KEY
 * - GOOGLE_ROUTES_API / google_routes_api (Kabir Vercel Production key name;
 *   one key with Places (New) + Geocoding + Routes enabled)
 * Restrict this key to server use — never expose as NEXT_PUBLIC_*.
 */
export function getGooglePlacesApiKey(): string | undefined {
  return (
    process.env.GOOGLE_PLACES_API_KEY?.trim() ||
    process.env.GOOGLE_MAPS_API_KEY?.trim() ||
    process.env.GOOGLE_ROUTES_API?.trim() ||
    process.env.google_routes_api?.trim() ||
    undefined
  );
}

export function isGooglePlacesConfigured(): boolean {
  return Boolean(getGooglePlacesApiKey());
}

/**
 * Browser Maps JavaScript API key (HTTP-referrer restricted).
 * Safe to expose as NEXT_PUBLIC_* — never reuse the unrestricted server key here
 * (including google_routes_api / GOOGLE_ROUTES_API).
 */
export function getGoogleMapsBrowserKey(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY?.trim() ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ||
    undefined
  );
}

export function isGoogleMapsBrowserConfigured(): boolean {
  return Boolean(getGoogleMapsBrowserKey());
}

/**
 * Routes optimize uses the same server key as Places
 * (GOOGLE_PLACES_API_KEY / GOOGLE_ROUTES_API / google_routes_api).
 */
export function isGoogleRoutesConfigured(): boolean {
  return isGooglePlacesConfigured();
}
