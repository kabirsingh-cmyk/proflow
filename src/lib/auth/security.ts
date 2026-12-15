/** Profile security helpers — MFA, sessions, password, delete. */

export function humanizeSecurityError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login") || lower.includes("invalid credentials")) {
    return "Current password is incorrect.";
  }
  if (lower.includes("same as the old") || lower.includes("same_password")) {
    return "Pick a password you haven’t used recently.";
  }
  if (lower.includes("weak") || lower.includes("at least")) {
    return "Use a stronger password (at least 8 characters).";
  }
  if (
    lower.includes("mfa") &&
    (lower.includes("disabled") || lower.includes("not enabled"))
  ) {
    return "Authenticator MFA is not enabled yet in Supabase → Authentication → MFA. Turn on TOTP, then try again.";
  }
  if (lower.includes("challenge") && lower.includes("expired")) {
    return "That code expired. Request a new one and try again.";
  }
  if (
    lower.includes("invalid") &&
    (lower.includes("code") || lower.includes("totp") || lower.includes("factor"))
  ) {
    return "That authenticator code is invalid. Try the latest 6-digit code.";
  }
  if (lower.includes("aal") || lower.includes("insufficient")) {
    return "Confirm your authenticator code first, then try again.";
  }
  if (lower.includes("session") && lower.includes("not found")) {
    return "Sign in again, then retry this security action.";
  }
  if (lower.includes("service role") || lower.includes("not configured")) {
    return "Account delete isn’t configured on this deploy (missing service role).";
  }
  return message;
}

export function parseBrowserLabel(userAgent: string | undefined): string {
  if (!userAgent) return "This browser";
  const ua = userAgent;
  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = "Safari";

  let os = "device";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return `${browser} on ${os}`;
}

export function formatSignedInAt(iso: string | undefined): string {
  if (!iso) return "Signed in";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export type PushPermissionState = "unsupported" | NotificationPermission;

export function readPushPermission(): PushPermissionState {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  return Notification.permission;
}

export async function requestPushPermission(): Promise<PushPermissionState> {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function sendTestPushNotification(): boolean {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return false;
  }
  if (Notification.permission !== "granted") return false;
  try {
    new Notification("Jobsflow", {
      body: "Push is allowed on this browser. Delivery to other devices needs a push provider later.",
      tag: "jobsflow-push-test",
    });
    return true;
  } catch {
    return false;
  }
}

export function userHasPasswordIdentity(user: {
  app_metadata?: { providers?: string[]; provider?: string };
  identities?: Array<{ provider?: string }> | null;
  email?: string | null;
}): boolean {
  const providers = new Set<string>();
  if (user.app_metadata?.provider) providers.add(user.app_metadata.provider);
  for (const p of user.app_metadata?.providers ?? []) providers.add(p);
  for (const identity of user.identities ?? []) {
    if (identity.provider) providers.add(identity.provider);
  }
  // Email/password accounts always include "email". Phone-only has no password.
  return providers.has("email");
}
