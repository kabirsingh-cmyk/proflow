/**
 * Resend env — never commit secrets.
 *
 * Prefer RESEND_API_KEY / RESEND_FROM_EMAIL (.env.example).
 * Also accept lowercase Vercel Production aliases Kabir already set
 * (resend_api_key) so live deploys work without a rename first.
 */

export function getResendApiKey(): string | undefined {
  return (
    process.env.RESEND_API_KEY?.trim() ||
    process.env.resend_api_key?.trim() ||
    undefined
  );
}

export function getResendFromEmail(): string | undefined {
  return (
    process.env.RESEND_FROM_EMAIL?.trim() ||
    process.env.resend_from_email?.trim() ||
    undefined
  );
}

/** True when the API key is present (from address may still be missing). */
export function isResendKeyPresent(): boolean {
  return Boolean(getResendApiKey());
}

/** True when live Resend can send (key + from address). */
export function isResendConfigured(): boolean {
  return Boolean(getResendApiKey() && getResendFromEmail());
}

export type ResendConfigStatus = {
  keyPresent: boolean;
  fromPresent: boolean;
  configured: boolean;
};

export function getResendConfigStatus(): ResendConfigStatus {
  const keyPresent = isResendKeyPresent();
  const fromPresent = Boolean(getResendFromEmail());
  return {
    keyPresent,
    fromPresent,
    configured: keyPresent && fromPresent,
  };
}
