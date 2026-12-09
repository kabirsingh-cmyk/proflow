/** Client-only keys for OAuth / phone signup handoff into ensureWorkspace. */

export const JOIN_SLUG_KEY = "proflow.join.slug";
export const JOIN_ROLE_KEY = "proflow.join.role";
export const INVITE_TOKEN_KEY = "proflow.invite.token";
export const SIGNUP_META_KEY = "proflow.signup.meta";

/** Join-by-slug may only mint office or tech (never admin/owner). */
export type JoinMembershipRole = "office" | "tech";

export type PendingSignupMeta = {
  full_name?: string;
  business_name?: string;
  /** When true, join failure must not create a new org. */
  require_join?: boolean;
  /** Join-by-slug membership role (ignored for invite accept). */
  join_role?: JoinMembershipRole;
};

export function parseJoinMembershipRole(
  raw: unknown,
): JoinMembershipRole {
  return raw === "office" ? "office" : "tech";
}

export function stashJoinSlug(slug: string | null) {
  if (typeof window === "undefined") return;
  const trimmed = slug?.trim().toLowerCase() || "";
  if (trimmed) {
    window.localStorage.setItem(JOIN_SLUG_KEY, trimmed);
  } else {
    window.localStorage.removeItem(JOIN_SLUG_KEY);
  }
}

export function stashJoinRole(role: JoinMembershipRole | null) {
  if (typeof window === "undefined") return;
  if (role === "office" || role === "tech") {
    window.localStorage.setItem(JOIN_ROLE_KEY, role);
  } else {
    window.localStorage.removeItem(JOIN_ROLE_KEY);
  }
}

export function readJoinRole(): JoinMembershipRole {
  if (typeof window === "undefined") return "tech";
  return parseJoinMembershipRole(window.localStorage.getItem(JOIN_ROLE_KEY));
}

export function clearJoinRole() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(JOIN_ROLE_KEY);
}

export function stashInviteToken(token: string | null) {
  if (typeof window === "undefined") return;
  const trimmed = token?.trim() || "";
  if (trimmed) {
    window.localStorage.setItem(INVITE_TOKEN_KEY, trimmed);
  } else {
    window.localStorage.removeItem(INVITE_TOKEN_KEY);
  }
}

export function readInviteToken(): string | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(INVITE_TOKEN_KEY);
  return raw?.trim() || null;
}

export function clearInviteToken() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(INVITE_TOKEN_KEY);
}

export function stashSignupMeta(meta: PendingSignupMeta | null) {
  if (typeof window === "undefined") return;
  if (
    !meta ||
    (!meta.full_name &&
      !meta.business_name &&
      !meta.require_join &&
      !meta.join_role)
  ) {
    window.localStorage.removeItem(SIGNUP_META_KEY);
    return;
  }
  window.localStorage.setItem(SIGNUP_META_KEY, JSON.stringify(meta));
}

export function readSignupMeta(): PendingSignupMeta | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(SIGNUP_META_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingSignupMeta;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function clearSignupMeta() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(SIGNUP_META_KEY);
}

/** Normalize to E.164 when possible (US 10-digit → +1…). */
export function normalizePhone(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("+")) {
    return `+${trimmed.slice(1).replace(/\D/g, "")}`;
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return digits ? `+${digits}` : "";
}
