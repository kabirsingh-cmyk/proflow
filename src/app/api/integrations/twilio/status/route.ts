import { NextResponse, type NextRequest } from "next/server";
import { getRequestOrigin } from "@/lib/supabase/origin";
import { getTwilioAuthToken } from "@/lib/twilio/env";
import { applySmsStatusCallback } from "@/lib/twilio/delivery";
import {
  twilioFormParams,
  verifyTwilioSignature,
} from "@/lib/twilio/signature";

/**
 * Twilio StatusCallback for outbound customer texts.
 * Public: Twilio posts here with no user session. X-Twilio-Signature is required.
 * Records delivered or failed and the Twilio error code. Does not store or log bodies.
 */

function callbackUrl(request: NextRequest): string {
  const origin = getRequestOrigin(request);
  return `${origin}${request.nextUrl.pathname}${request.nextUrl.search}`;
}

export async function POST(request: NextRequest) {
  const authToken = getTwilioAuthToken();
  if (!authToken) {
    return NextResponse.json(
      { ok: false, error: "Twilio status callback is not configured" },
      { status: 503 },
    );
  }

  const body = await request.text();
  const params = twilioFormParams(body);
  const signature = request.headers.get("x-twilio-signature");
  const url = callbackUrl(request);

  if (
    !verifyTwilioSignature({
      url,
      params,
      signature,
      authToken,
    })
  ) {
    return NextResponse.json({ ok: false, error: "Bad signature" }, { status: 403 });
  }

  const messageSid = params.MessageSid?.trim() || params.SmsSid?.trim() || "";
  const messageStatus =
    params.MessageStatus?.trim() || params.SmsStatus?.trim() || "";
  if (!messageSid || !messageStatus) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const result = await applySmsStatusCallback({
    deliveryId: request.nextUrl.searchParams.get("delivery") || undefined,
    messageSid,
    messageStatus,
    errorCode: params.ErrorCode || null,
  });

  if (result === "unavailable") {
    return NextResponse.json(
      { ok: false, error: "SMS delivery tracking is not configured" },
      { status: 503 },
    );
  }
  if (result === "missing") {
    // Twilio accepted the send before the SID row was attached. Ask for a retry.
    return NextResponse.json({ ok: false, error: "Unknown message" }, { status: 503 });
  }

  return NextResponse.json({ ok: true, result });
}
