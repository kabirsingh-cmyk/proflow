import { NextResponse } from "next/server";
import { getAiConfigStatus } from "@/lib/ai/env";

/**
 * Public-ish status for the Exception desk honesty badge.
 * Never returns the API key — only whether OpenAI is configured + model name.
 */
export async function GET() {
  const status = getAiConfigStatus();
  return NextResponse.json({
    ok: true,
    configured: status.configured,
    provider: status.provider,
    model: status.configured ? status.model : null,
  });
}
