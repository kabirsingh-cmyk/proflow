import type { NotifyMessage } from "@/lib/notify/types";
import { getSettingsSnapshot } from "@/lib/settings";
import { getWorkspaceState } from "@/lib/workspace/store";

/**
 * Resolve the shop/company display name for Resend From branding.
 * Prefers explicit notify meta, then Profile businessName, then org name.
 * Server-side without meta returns null (caller falls back to env / Jobsflow).
 */
export function resolveShopDisplayName(
  message?: Pick<NotifyMessage, "meta"> | null,
): string | null {
  const meta = message?.meta;
  if (meta) {
    for (const key of ["shopDisplayName", "businessName", "orgName"] as const) {
      const value = meta[key];
      if (typeof value === "string" && value.trim()) {
        return value.trim();
      }
    }
  }

  if (typeof window === "undefined") {
    return null;
  }

  const workspace = getWorkspaceState();
  // Avoid demo DEFAULT_SETTINGS ("Edwards…") before the workspace is ready.
  if (workspace.ready) {
    const fromSettings = getSettingsSnapshot().businessName?.trim();
    if (fromSettings) return fromSettings;
  }

  const orgName = workspace.orgName?.trim();
  if (orgName) return orgName;

  return null;
}
