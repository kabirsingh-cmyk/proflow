import { NextResponse } from "next/server";
import { enforceGoogleRateLimit } from "@/lib/api-rate-limit";
import { autocompleteAddresses } from "@/lib/google/places";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

export async function POST(request: Request) {
  const limited = await enforceGoogleRateLimit();
  if (limited) return limited;

  let body: { input?: string; query?: string } = {};
  try {
    body = (await readJsonBody(request)) as typeof body;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const input = (body.input ?? body.query ?? "").trim();
  const result = await autocompleteAddresses(input);

  return NextResponse.json({
    ok: true,
    ...result,
  });
}
