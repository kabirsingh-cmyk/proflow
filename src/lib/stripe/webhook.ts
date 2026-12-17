import type Stripe from "stripe";

function readSecret(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

export type StripeWebhookSecretKind = "platform" | "connect";

export type StripeWebhookVerifyResult =
  | {
      ok: true;
      event: Stripe.Event;
      secretKind: StripeWebhookSecretKind;
      source: "platform" | "connect";
    }
  | { ok: false; error: "not_configured" | "bad_signature" };

/** Log once at process start when a destination secret is missing. */
export function warnStripeWebhookSecrets() {
  warnMissingSecrets(
    readSecret("STRIPE_WEBHOOK_SECRET"),
    readSecret("STRIPE_CONNECT_WEBHOOK_SECRET"),
  );
}

function warnMissingSecrets(
  platformSecret: string | undefined,
  connectSecret: string | undefined,
) {
  if (!platformSecret) {
    console.warn(
      "[stripe webhook] STRIPE_WEBHOOK_SECRET is missing; platform events cannot be verified",
    );
  }
  if (!connectSecret) {
    console.warn(
      "[stripe webhook] STRIPE_CONNECT_WEBHOOK_SECRET is missing; connected-account events cannot be verified",
    );
  }
}

/**
 * Verify a Stripe webhook against the platform secret, then the Connect secret.
 * Raw body must be the exact bytes Stripe signed — do not JSON.parse first.
 */
export function verifyStripeWebhookEvent(
  stripe: Stripe,
  rawBody: string,
  signature: string,
): StripeWebhookVerifyResult {
  const platformSecret = readSecret("STRIPE_WEBHOOK_SECRET");
  const connectSecret = readSecret("STRIPE_CONNECT_WEBHOOK_SECRET");
  warnMissingSecrets(platformSecret, connectSecret);

  if (!platformSecret && !connectSecret) {
    return { ok: false, error: "not_configured" };
  }

  const attempts: Array<{ secret: string; kind: StripeWebhookSecretKind }> = [];
  if (platformSecret) attempts.push({ secret: platformSecret, kind: "platform" });
  if (connectSecret) attempts.push({ secret: connectSecret, kind: "connect" });

  for (const attempt of attempts) {
    try {
      const event = stripe.webhooks.constructEvent(
        rawBody,
        signature,
        attempt.secret,
      );
      const source = event.account ? "connect" : "platform";
      console.info(
        `[stripe webhook] verified with ${attempt.kind} secret (${attempt.kind === "platform" ? "STRIPE_WEBHOOK_SECRET" : "STRIPE_CONNECT_WEBHOOK_SECRET"}); routed as ${source}${event.account ? ` account=${event.account}` : ""}`,
      );
      return { ok: true, event, secretKind: attempt.kind, source };
    } catch {
      // Try the other destination secret.
    }
  }

  return { ok: false, error: "bad_signature" };
}
