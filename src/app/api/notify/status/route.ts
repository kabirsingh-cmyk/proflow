import { NextResponse } from "next/server";
import { getResendConfigStatus } from "@/lib/resend/env";
import { isTwilioConfigured } from "@/lib/notify/providers/twilio";

/**
 * Public (no secrets) notify provider status for office UI.
 * Enables Send email when Resend is fully configured.
 */
export async function GET() {
  const resend = getResendConfigStatus();
  return NextResponse.json({
    ok: true,
    resend: {
      keyPresent: resend.keyPresent,
      fromPresent: resend.fromPresent,
      configured: resend.configured,
      active: resend.keyPresent,
    },
    twilio: {
      configured: isTwilioConfigured(),
      active: false,
    },
    mock: {
      configured: true,
      active: !resend.keyPresent,
    },
  });
}
