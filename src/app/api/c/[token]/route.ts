import { NextResponse } from "next/server";
import {
  CUSTOMER_LINK_HEADERS,
  CUSTOMER_LINK_UNAVAILABLE,
  loadCustomerLinkView,
  rateLimitCustomerLink,
} from "@/lib/customer-links";

function json(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: CUSTOMER_LINK_HEADERS });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const limited = await rateLimitCustomerLink(request);
  if (!limited.ok) {
    return NextResponse.json(
      { ok: false, error: "Too many requests. Try again shortly." },
      {
        status: 429,
        headers: {
          ...CUSTOMER_LINK_HEADERS,
          "Retry-After": String(limited.retryAfterSec),
        },
      },
    );
  }

  const { token } = await context.params;
  const view = await loadCustomerLinkView(token);
  if (!view) {
    return json(404, { ok: false, error: CUSTOMER_LINK_UNAVAILABLE });
  }
  return json(200, { ok: true, ...view });
}
