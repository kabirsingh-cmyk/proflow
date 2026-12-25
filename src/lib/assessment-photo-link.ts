/** Public assessment photo-link helpers. No staff workspace reads. */

import { timingSafeEqual } from "node:crypto";

export const PHOTO_LINK_MAX_FILES = 10;
export const PHOTO_LINK_MAX_TOTAL = 40;
export const PHOTO_LINK_MAX_BYTES = 10 * 1024 * 1024;
export const PHOTO_LINK_MAX_NOTE = 2000;
/** Customer photo links stay open this long after the ask (or the latest re-ask). */
export const PHOTO_LINK_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const PHOTO_LINK_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

export type CustomerAssessmentPhoto = {
  id: string;
  label: string;
  createdAt: string;
  path: string;
  url?: string | null;
};

export type PhotoLinkPublicView = {
  businessName: string;
  photoQuestion: string;
  siteAddress: string | null;
  askedAt: string | null;
  photos: { id: string; label: string; url: string | null }[];
  reply: string;
};

export function tokensMatch(expected: string, given: string): boolean {
  const left = Buffer.from(expected);
  const right = Buffer.from(given);
  if (left.length === 0 || left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function photoLinkIsOpen(input: {
  status: string;
  photoLinkToken: string | null;
  token: string;
  createdAt?: string | null;
  nowMs?: number;
}): boolean {
  if (!input.photoLinkToken || !input.token) return false;
  if (input.status !== "waiting_on_customer") return false;
  if (!tokensMatch(input.photoLinkToken, input.token)) return false;
  if (!input.createdAt) return false;
  const created = Date.parse(input.createdAt);
  if (!Number.isFinite(created)) return false;
  const now = input.nowMs ?? Date.now();
  return now - created < PHOTO_LINK_TTL_MS;
}

export function photoPathBelongsToAssessment(
  path: string,
  organizationId: string,
  assessmentId: string,
): boolean {
  if (!path || !organizationId || !assessmentId) return false;
  if (path.includes("..") || path.includes("\\")) return false;
  return path.startsWith(`${organizationId}/assessments/${assessmentId}/`);
}

export function photosSafeToSign(
  photos: CustomerAssessmentPhoto[],
  organizationId: string,
  assessmentId: string,
): CustomerAssessmentPhoto[] {
  return photos.filter((photo) =>
    photoPathBelongsToAssessment(photo.path, organizationId, assessmentId),
  );
}

export function parseCustomerPhotos(raw: unknown): CustomerAssessmentPhoto[] {
  if (!Array.isArray(raw)) return [];
  const photos: CustomerAssessmentPhoto[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.path !== "string") continue;
    photos.push({
      id: row.id,
      label: typeof row.label === "string" ? row.label : "Photo",
      createdAt:
        typeof row.createdAt === "string"
          ? row.createdAt
          : new Date().toISOString(),
      path: row.path,
      url: typeof row.url === "string" ? row.url : null,
    });
  }
  return photos;
}

export function siteAddressLine(site: {
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
} | null): string | null {
  if (!site) return null;
  const line = [site.line1, site.line2, site.city, site.state, site.zip]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(", ");
  return line || null;
}

export function extensionForPhoto(fileName: string, mime: string): string {
  const fromName = fileName.split(".").pop()?.toLowerCase() || "";
  if (["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(fromName)) {
    return fromName === "jpeg" ? "jpg" : fromName;
  }
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/heic") return "heic";
  if (mime === "image/heif") return "heif";
  return "jpg";
}

export function normalizePhotoMime(fileName: string, mime: string): string {
  const lower = mime.trim().toLowerCase();
  if (PHOTO_LINK_MIME_TYPES.has(lower)) return lower;
  const ext = fileName.split(".").pop()?.toLowerCase() || "";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "heic") return "image/heic";
  if (ext === "heif") return "image/heif";
  return lower;
}
