import { NextResponse } from "next/server";
import { searchBusinessListings } from "@/lib/google/places";

export async function POST(request: Request) {
  let body: { query?: string; businessPhone?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const query = (body.query ?? "").trim();
  if (!query) {
    return NextResponse.json({
      ok: true,
      listings: [],
      mode: "demo",
    });
  }

  const result = await searchBusinessListings({
    query,
    businessPhone: body.businessPhone,
  });

  return NextResponse.json({
    ok: true,
    ...result,
  });
}
