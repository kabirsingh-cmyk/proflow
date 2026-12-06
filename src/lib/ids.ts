/** Entity ID helpers — avoid fixed global seed PKs colliding across tenants. */

/** Named demo org(s) that may keep classic seed ids (cus-chen, etc.). */
export const DEMO_SEED_ORG_SLUGS = new Set(["simply-simp"]);

export function isDemoSeedOrgSlug(slug: string | null | undefined): boolean {
  if (!slug) return false;
  return DEMO_SEED_ORG_SLUGS.has(slug.trim().toLowerCase());
}

function randomSuffix(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "");
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** New mutable entity ids — uuid-backed, prefix for readability. */
export function createEntityId(prefix: string): string {
  const clean = prefix.replace(/[^a-z0-9]+/gi, "").toLowerCase() || "id";
  return `${clean}_${randomSuffix()}`;
}

/**
 * Stable-but-org-scoped seed ids for catalog starters (price book, checklists).
 * Demo org may keep bare base ids; everyone else gets an org suffix.
 */
export function orgScopedSeedId(
  baseId: string,
  orgId: string,
  orgSlug?: string | null,
): string {
  if (isDemoSeedOrgSlug(orgSlug)) return baseId;
  const short = orgId.replace(/-/g, "").slice(0, 12);
  return `${baseId}__${short}`;
}
