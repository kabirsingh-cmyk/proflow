import Stripe from "stripe";
import { getStripeSecretKey } from "@/lib/stripe/env";

let cached: Stripe | null = null;

/** Platform Stripe client. Null when STRIPE_SECRET_KEY is missing. */
export function getStripe(): Stripe | null {
  const key = getStripeSecretKey();
  if (!key) return null;
  if (!cached) {
    cached = new Stripe(key, {
      apiVersion: "2026-02-25.clover",
      typescript: true,
    });
  }
  return cached;
}
