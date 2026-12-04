import { NextResponse } from "next/server";
import { googleConnectCapabilities } from "@/lib/google/env";

export async function GET() {
  return NextResponse.json({
    ok: true,
    capabilities: googleConnectCapabilities(),
  });
}
