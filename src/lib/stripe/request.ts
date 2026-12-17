import { NextResponse, type NextRequest } from "next/server";
import { STRIPE_ORG_HEADER } from "@/lib/stripe/constants";
import {
  resolveStripeScope,
  type ScopeResult,
} from "@/lib/stripe/connection";

export function orgHintFrom(request: NextRequest): string | null {
  return (
    request.headers.get(STRIPE_ORG_HEADER) ||
    request.nextUrl.searchParams.get("org") ||
    null
  );
}

export async function scopeForRequest(
  request: NextRequest,
): Promise<ScopeResult> {
  return resolveStripeScope(orgHintFrom(request));
}

export function scopeErrorJson(result: Extract<ScopeResult, { ok: false }>) {
  return NextResponse.json(
    { ok: false, error: result.error, code: result.code },
    { status: result.status },
  );
}
