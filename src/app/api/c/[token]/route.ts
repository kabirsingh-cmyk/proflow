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
  const limited = await rateLimitCustomerLink(request, "open");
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
  const loaded = await loadCustomerLinkView(token);
  if (!loaded.ok) {
    if (loaded.status === 503) {
      return json(503, {
        ok: false,
        error: "We couldn't load this right now. Please try again.",
      });
    }
    return json(404, { ok: false, error: CUSTOMER_LINK_UNAVAILABLE });
  }
  return json(200, { ok: true, ...loaded.view });
}
