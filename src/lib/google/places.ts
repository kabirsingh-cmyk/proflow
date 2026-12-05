import {
  getGooglePlacesApiKey,
  isGooglePlacesConfigured,
} from "@/lib/google/env";

export type AddressSuggestion = {
  placeId: string;
  primaryText: string;
  secondaryText: string;
  description: string;
};

export type ResolvedAddress = {
  placeId: string;
  formattedAddress: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  lat: number | null;
  lng: number | null;
  mode: "places" | "demo";
  warning?: string;
};

type AutocompleteResult = {
  suggestions: AddressSuggestion[];
  mode: "places" | "demo";
  warning?: string;
};

/** Bay Area demo seeds — used when Places key is missing. */
const DEMO_PLACES: Array<
  AddressSuggestion & {
    line1: string;
    line2: string;
    city: string;
    state: string;
    zip: string;
    country: string;
    lat: number;
    lng: number;
  }
> = [
  {
    placeId: "demo-address-chen-1",
    primaryText: "412 Valencia St",
    secondaryText: "San Francisco, CA 94103",
    description: "412 Valencia St, San Francisco, CA 94103",
    line1: "412 Valencia St",
    line2: "",
    city: "San Francisco",
    state: "CA",
    zip: "94103",
    country: "US",
    lat: 37.7649,
    lng: -122.4218,
  },
  {
    placeId: "demo-address-chen-2",
    primaryText: "888 Capp St",
    secondaryText: "San Francisco, CA 94110",
    description: "888 Capp St, San Francisco, CA 94110",
    line1: "888 Capp St",
    line2: "Unit 4B",
    city: "San Francisco",
    state: "CA",
    zip: "94110",
    country: "US",
    lat: 37.7565,
    lng: -122.4182,
  },
  {
    placeId: "demo-address-ortiz-1",
    primaryText: "88 Telegraph Ave",
    secondaryText: "Oakland, CA 94609",
    description: "88 Telegraph Ave, Oakland, CA 94609",
    line1: "88 Telegraph Ave",
    line2: "Unit B",
    city: "Oakland",
    state: "CA",
    zip: "94609",
    country: "US",
    lat: 37.8271,
    lng: -122.2668,
  },
  {
    placeId: "demo-address-ortiz-2",
    primaryText: "1200 Broadway",
    secondaryText: "Oakland, CA 94612",
    description: "1200 Broadway, Oakland, CA 94612",
    line1: "1200 Broadway",
    line2: "",
    city: "Oakland",
    state: "CA",
    zip: "94612",
    country: "US",
    lat: 37.8032,
    lng: -122.2712,
  },
  {
    placeId: "demo-address-nguyen-1",
    primaryText: "77 Willow Rd",
    secondaryText: "Menlo Park, CA 94025",
    description: "77 Willow Rd, Menlo Park, CA 94025",
    line1: "77 Willow Rd",
    line2: "",
    city: "Menlo Park",
    state: "CA",
    zip: "94025",
    country: "US",
    lat: 37.4529,
    lng: -122.1817,
  },
  {
    placeId: "demo-address-ferry",
    primaryText: "1 Ferry Building",
    secondaryText: "San Francisco, CA 94111",
    description: "1 Ferry Building, San Francisco, CA 94111",
    line1: "1 Ferry Building",
    line2: "",
    city: "San Francisco",
    state: "CA",
    zip: "94111",
    country: "US",
    lat: 37.7955,
    lng: -122.3937,
  },
];

function demoAutocomplete(query: string): AutocompleteResult {
  const q = query.trim().toLowerCase();
  const suggestions = DEMO_PLACES.filter(
    (place) =>
      !q ||
      place.description.toLowerCase().includes(q) ||
      place.primaryText.toLowerCase().includes(q) ||
      place.city.toLowerCase().includes(q),
  )
    .slice(0, 6)
    .map(({ placeId, primaryText, secondaryText, description }) => ({
      placeId,
      primaryText,
      secondaryText,
      description,
    }));

  return {
    suggestions,
    mode: "demo",
    warning:
      "Places key not set — showing demo Bay Area addresses. Add GOOGLE_PLACES_API_KEY for live autocomplete.",
  };
}

function demoDetails(placeId: string): ResolvedAddress | null {
  const match = DEMO_PLACES.find((place) => place.placeId === placeId);
  if (!match) return null;
  return {
    placeId: match.placeId,
    formattedAddress: match.description,
    line1: match.line1,
    line2: match.line2,
    city: match.city,
    state: match.state,
    zip: match.zip,
    country: match.country,
    lat: match.lat,
    lng: match.lng,
    mode: "demo",
  };
}

type AddressComponent = {
  longText?: string;
  shortText?: string;
  types?: string[];
};

function componentOf(
  components: AddressComponent[],
  type: string,
  preferShort = false,
): string {
  const hit = components.find((c) => c.types?.includes(type));
  if (!hit) return "";
  return (
    (preferShort ? hit.shortText : hit.longText) ||
    hit.longText ||
    hit.shortText ||
    ""
  );
}

function parseAddressParts(
  formattedAddress: string,
  components: AddressComponent[],
): Pick<
  ResolvedAddress,
  "line1" | "line2" | "city" | "state" | "zip" | "country"
> {
  const streetNumber = componentOf(components, "street_number");
  const route = componentOf(components, "route");
  const line1 = [streetNumber, route].filter(Boolean).join(" ").trim();
  const line2 =
    componentOf(components, "subpremise") ||
    componentOf(components, "premise") ||
    "";
  const city =
    componentOf(components, "locality") ||
    componentOf(components, "sublocality") ||
    componentOf(components, "postal_town") ||
    "";
  const state = componentOf(components, "administrative_area_level_1", true);
  const zip = componentOf(components, "postal_code");
  const country = componentOf(components, "country", true) || "US";

  if (line1 || city) {
    return { line1, line2, city, state, zip, country };
  }

  const parts = formattedAddress.split(",").map((p) => p.trim());
  return {
    line1: parts[0] || formattedAddress,
    line2: "",
    city: parts[1] || "",
    state: (parts[2] || "").split(/\s+/)[0] || "",
    zip: (parts[2] || "").split(/\s+/)[1] || "",
    country: parts[3] || "US",
  };
}

export async function autocompleteAddresses(
  input: string,
): Promise<AutocompleteResult> {
  const query = input.trim();
  if (!query) {
    return {
      suggestions: [],
      mode: isGooglePlacesConfigured() ? "places" : "demo",
    };
  }

  if (!isGooglePlacesConfigured()) {
    return demoAutocomplete(query);
  }

  try {
    const key = getGooglePlacesApiKey()!;
    const res = await fetch(
      "https://places.googleapis.com/v1/places:autocomplete",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
        },
        body: JSON.stringify({
          input: query,
          includedPrimaryTypes: ["street_address", "premise", "subpremise"],
          locationBias: {
            circle: {
              center: { latitude: 37.7749, longitude: -122.4194 },
              radius: 80000.0,
            },
          },
        }),
      },
    );

    if (!res.ok) {
      const body = await res.text();
      const fallback = demoAutocomplete(query);
      return {
        ...fallback,
        warning: `Places autocomplete failed (${res.status}). Demo suggestions shown. ${body.slice(0, 160)}`,
      };
    }

    const json = (await res.json()) as {
      suggestions?: Array<{
        placePrediction?: {
          placeId?: string;
          place?: string;
          text?: { text?: string };
          structuredFormat?: {
            mainText?: { text?: string };
            secondaryText?: { text?: string };
          };
        };
      }>;
    };

    const suggestions: AddressSuggestion[] = (json.suggestions ?? [])
      .map((row) => {
        const pred = row.placePrediction;
        if (!pred) return null;
        const placeId =
          pred.placeId || pred.place?.replace(/^places\//, "") || "";
        if (!placeId) return null;
        const primaryText =
          pred.structuredFormat?.mainText?.text ||
          pred.text?.text ||
          "Address";
        const secondaryText =
          pred.structuredFormat?.secondaryText?.text || "";
        return {
          placeId,
          primaryText,
          secondaryText,
          description:
            pred.text?.text ||
            [primaryText, secondaryText].filter(Boolean).join(", "),
        };
      })
      .filter((row): row is AddressSuggestion => Boolean(row));

    return { suggestions, mode: "places" };
  } catch (error) {
    const fallback = demoAutocomplete(query);
    return {
      ...fallback,
      warning: `Places unreachable (${error instanceof Error ? error.message : "error"}). Demo suggestions shown.`,
    };
  }
}

export async function resolvePlaceAddress(
  placeId: string,
): Promise<ResolvedAddress | null> {
  const id = placeId.trim();
  if (!id) return null;

  if (id.startsWith("demo-") || !isGooglePlacesConfigured()) {
    const demo = demoDetails(id);
    if (demo) return demo;
    if (!isGooglePlacesConfigured()) {
      return {
        placeId: id,
        formattedAddress: "",
        line1: "",
        line2: "",
        city: "",
        state: "",
        zip: "",
        country: "US",
        lat: null,
        lng: null,
        mode: "demo",
        warning: "Places key not set — could not resolve coordinates.",
      };
    }
  }

  try {
    const key = getGooglePlacesApiKey()!;
    const res = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(id)}`,
      {
        headers: {
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask":
            "id,formattedAddress,addressComponents,location,shortFormattedAddress",
        },
      },
    );

    if (!res.ok) {
      const demo = demoDetails(id);
      if (demo) {
        return {
          ...demo,
          warning: `Place details failed (${res.status}). Using demo match.`,
        };
      }
      return null;
    }

    const json = (await res.json()) as {
      id?: string;
      formattedAddress?: string;
      shortFormattedAddress?: string;
      addressComponents?: AddressComponent[];
      location?: { latitude?: number; longitude?: number };
    };

    const formattedAddress =
      json.formattedAddress || json.shortFormattedAddress || "";
    const parts = parseAddressParts(
      formattedAddress,
      json.addressComponents ?? [],
    );

    return {
      placeId: json.id || id,
      formattedAddress,
      ...parts,
      lat:
        typeof json.location?.latitude === "number"
          ? json.location.latitude
          : null,
      lng:
        typeof json.location?.longitude === "number"
          ? json.location.longitude
          : null,
      mode: "places",
    };
  } catch (error) {
    const demo = demoDetails(id);
    if (demo) {
      return {
        ...demo,
        warning: `Place details unreachable (${error instanceof Error ? error.message : "error"}).`,
      };
    }
    return null;
  }
}
