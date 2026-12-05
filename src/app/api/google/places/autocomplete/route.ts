import { NextResponse } from "next/server";
import { autocompleteAddresses } from "@/lib/google/places";

export async function POST(request: Request) {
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
