import { createHash, randomBytes } from "node:crypto";

export const BECCA_KEY_PREFIX = "pf_becca_";
export const DEMO_API_KEY = "pf_becca_demo_local";

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key.trim(), "utf8").digest("hex");
}

export function mintBeccaApiKey(): { key: string; prefix: string; hash: string } {
  const secret = randomBytes(24).toString("base64url");
  const key = `${BECCA_KEY_PREFIX}${secret}`;
  return {
    key,
    prefix: key.slice(0, 16),
    hash: hashApiKey(key),
  };
}

export function extractBearer(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export function isDemoKey(key: string): boolean {
  const trimmed = key.trim();
  return (
    trimmed === DEMO_API_KEY ||
    trimmed.startsWith("pf_becca_demo_") ||
    trimmed === "becca-demo"
  );
}
