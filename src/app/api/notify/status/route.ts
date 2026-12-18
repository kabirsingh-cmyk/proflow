import { NextResponse } from "next/server";
import { getResendConfigStatus } from "@/lib/resend/env";
import { isTwilioConfigured } from "@/lib/twilio/env";

/**
 * Public (no secrets) notify provider status for office UI.
 * Enables Send email when Resend is fully configured.
 * Twilio is active when account credentials and a sender are present.
 */
export async function GET() {
  const resend = getResendConfigStatus();
  const twilioReady = isTwilioConfigured();
  return NextResponse.json({
    ok: true,
    resend: {
      keyPresent: resend.keyPresent,
      fromPresent: resend.fromPresent,
      configured: resend.configured,
      active: resend.keyPresent,
    },
    twilio: {
      configured: twilioReady,
      active: twilioReady,
    },
    mock: {
      configured: true,
      active: !resend.keyPresent,
    },
  });
}
