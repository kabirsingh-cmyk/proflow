/** Google Places / Maps env — never commit secrets. */

/**
 * Server-only Places/Maps key for Autocomplete + Place Details.
 * Prefer GOOGLE_PLACES_API_KEY; GOOGLE_MAPS_API_KEY is an accepted alias.
 * Restrict this key to Places API (New) and your server IPs / none for local.
 */
export function getGooglePlacesApiKey(): string | undefined {
  return (
    process.env.GOOGLE_PLACES_API_KEY?.trim() ||
    process.env.GOOGLE_MAPS_API_KEY?.trim() ||
    undefined
  );
}

export function isGooglePlacesConfigured(): boolean {
  return Boolean(getGooglePlacesApiKey());
}

/**
 * Browser Maps JavaScript API key (HTTP-referrer restricted).
 * Safe to expose as NEXT_PUBLIC_* — never reuse the unrestricted server key here.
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
