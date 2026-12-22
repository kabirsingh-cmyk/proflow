import { NextResponse } from "next/server";
import { enforceGoogleRateLimit } from "@/lib/api-rate-limit";
import { autocompleteAddresses } from "@/lib/google/places";

export async function POST(request: Request) {
  const limited = await enforceGoogleRateLimit();
  if (limited) return limited;

  let body: { input?: string; query?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const input = (body.input ?? body.query ?? "").trim();
  const result = await autocompleteAddresses(input);

  return NextResponse.json({
    ok: true,
    ...result,
  });
}
