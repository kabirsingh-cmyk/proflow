/**
 * Office "Approve for customer" — pure quote math with no workspace imports,
 * so the server route and unit tests can share it.
 */

export type QuoteApprovalMethod = "phone" | "in_person" | "email" | "other";
export type QuoteApprovedVia = "customer_portal" | "office";
export type QuoteTier = "good" | "better" | "best";

export type ApprovalService = {
  id: string;
  name: string;
  description: string;
  quantity: number;
  unitCents: number;
  scheduleNote: string;
  priceBookItemId: string | null;
  itemType: "labor" | "material" | "other";
  optional: boolean;
  tier?: QuoteTier | null;
};

export type ApprovalQuote = {
  id: string;
  status: string;
  services: ApprovalService[];
  taxRateBps: number;
  validUntil: string | null;
  acceptedAt: string | null;
  declinedAt: string | null;
  approvedVia: QuoteApprovedVia | null;
  approvedByUserId: string | null;
  approvedMethod: QuoteApprovalMethod | null;
  approvedByName: string | null;
  approvalNote: string | null;
  /** Office user who recorded the approval. Stored off the quotes row. */
  recordedByName?: string | null;
  activity: { id: string; at: string; label: string }[];
  updatedAt: string;
};

export function parseQuoteApprovalMethod(
  raw: unknown,
): QuoteApprovalMethod | null {
  return raw === "phone" ||
    raw === "in_person" ||
    raw === "email" ||
    raw === "other"
    ? raw
    : null;
}

export function parseQuoteApprovedVia(raw: unknown): QuoteApprovedVia | null {
  return raw === "customer_portal" || raw === "office" ? raw : null;
}

function parseTier(raw: unknown): QuoteTier | null {
  return raw === "good" || raw === "better" || raw === "best" ? raw : null;
}

function quoteHasTiers(quote: Pick<ApprovalQuote, "services">): boolean {
  return quote.services.some((service) => service.tier != null);
}

function servicesForTier(
  quote: Pick<ApprovalQuote, "services">,
  tier: QuoteTier,
): ApprovalService[] {
  return quote.services.filter(
    (service) => service.tier == null || service.tier === tier,
  );
}

function serviceSubtotalCents(service: ApprovalService): number {
  const qty = Number.isFinite(service.quantity) ? service.quantity : 0;
  const unit = Number.isFinite(service.unitCents) ? service.unitCents : 0;
  return Math.round(qty * unit);
}

function quoteTotalCents(
  quote: Pick<ApprovalQuote, "services" | "taxRateBps">,
  selected: ReadonlySet<string>,
): number {
  const subtotal = quote.services
    .filter((service) => !service.optional || selected.has(service.id))
    .reduce((sum, service) => sum + serviceSubtotalCents(service), 0);
  const bps = Number.isFinite(quote.taxRateBps) ? quote.taxRateBps : 0;
  return subtotal + Math.round((subtotal * bps) / 10000);
}

function todayIsoDate(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function effectiveOfficeStatus(quote: ApprovalQuote): string {
  if (
    quote.status === "draft" ||
    quote.status === "accepted" ||
    quote.status === "declined" ||
    quote.status === "void" ||
    quote.status === "expired"
  ) {
    return quote.status;
  }
  if (
    quote.status === "sent" &&
    quote.validUntil &&
    quote.validUntil < todayIsoDate()
  ) {
    return "expired";
  }
  return quote.status;
}

export function quoteCanOfficeApprove(quote: ApprovalQuote): boolean {
  const status = effectiveOfficeStatus(quote);
  return status === "draft" || status === "sent" || status === "expired";
}

export function applyApprovalSelections<T extends ApprovalQuote>(
  quote: T,
  opts: {
    selectedTier?: QuoteTier | null;
    selectedOptionalIds?: ReadonlySet<string>;
  },
): T {
  let working = quote;
  if (opts.selectedTier && quoteHasTiers(quote)) {
    working = {
      ...quote,
      services: servicesForTier(quote, opts.selectedTier).map((service) => ({
        ...service,
        tier: null,
      })),
      updatedAt: new Date().toISOString(),
    };
  }
  const selected =
    opts.selectedOptionalIds ??
    new Set(
      working.services
        .filter((service) => service.optional)
        .map((service) => service.id),
    );
  const services = working.services.filter(
    (service) => !service.optional || selected.has(service.id),
  );
  if (services.length === working.services.length) return working;
  return {
    ...working,
    services,
    updatedAt: new Date().toISOString(),
  };
}

export function quoteApprovalTotalCents(
  quote: Pick<ApprovalQuote, "services" | "taxRateBps">,
  opts: {
    selectedTier?: QuoteTier | null;
    selectedOptionalIds: ReadonlySet<string>;
  },
): number {
  const scoped =
    opts.selectedTier && quoteHasTiers(quote)
      ? { ...quote, services: servicesForTier(quote, opts.selectedTier) }
      : quote;
  return quoteTotalCents(scoped, opts.selectedOptionalIds);
}

/** Customer-safe. quotes.activity is readable by portal customers. */
export function quoteApprovalActivityLabel(
  method: QuoteApprovalMethod,
  approvedByName: string,
): string {
  const how =
    method === "phone"
      ? "by phone"
      : method === "in_person"
        ? "in person"
        : method === "email"
          ? "by email"
          : "by other";
  return `Approved ${how} for ${approvedByName}`;
}

export type OfficeQuoteApprovalInput = {
  method: string;
  approvedByName: string;
  note?: string | null;
  selectedTier?: QuoteTier | null;
  selectedOptionalIds: readonly string[];
  agreedTotalCents: number;
  approvedByUserId: string | null;
  recorderName: string;
};

export type OfficeQuoteApprovalResult<T extends ApprovalQuote> =
  | { ok: true; quote: T }
  | { ok: false; status: number; reason: string; message: string };

export function applyOfficeQuoteApproval<T extends ApprovalQuote>(
  quote: T,
  input: OfficeQuoteApprovalInput,
): OfficeQuoteApprovalResult<T> {
  if (
    quote.status === "accepted" ||
    quote.status === "declined" ||
    quote.status === "void"
  ) {
    return {
      ok: false,
      status: 409,
      reason: "already_closed",
      message:
        quote.status === "accepted"
          ? "This quote is already accepted"
          : "This quote can no longer be approved",
    };
  }
  if (!quoteCanOfficeApprove(quote)) {
    return {
      ok: false,
      status: 409,
      reason: "not_approvable",
      message: "This quote can no longer be approved",
    };
  }
  if (quote.services.length === 0) {
    return {
      ok: false,
      status: 400,
      reason: "no_lines",
      message: "Add at least one line before approving",
    };
  }

  const method = parseQuoteApprovalMethod(input.method);
  if (!method) {
    return {
      ok: false,
      status: 400,
      reason: "method_required",
      message: "Say how the customer approved",
    };
  }
  const approvedByName = input.approvedByName.trim();
  if (!approvedByName) {
    return {
      ok: false,
      status: 400,
      reason: "name_required",
      message: "Enter who approved",
    };
  }

  const hasTiers = quoteHasTiers(quote);
  const selectedTier = hasTiers ? parseTier(input.selectedTier) : null;
  if (hasTiers) {
    if (
      !selectedTier ||
      !quote.services.some((service) => service.tier === selectedTier)
    ) {
      return {
        ok: false,
        status: 400,
        reason: "tier_required",
        message: "Pick the package the customer chose",
      };
    }
  }

  const selectedOptionalIds = new Set(
    input.selectedOptionalIds.filter((id) => typeof id === "string" && id),
  );
  const expectedTotal = quoteApprovalTotalCents(quote, {
    selectedTier,
    selectedOptionalIds,
  });
  if (
    !Number.isFinite(input.agreedTotalCents) ||
    Math.round(input.agreedTotalCents) !== expectedTotal
  ) {
    return {
      ok: false,
      status: 400,
      reason: "total_mismatch",
      message: "Confirm the total the customer agreed to",
    };
  }

  const withSelections = applyApprovalSelections(quote, {
    selectedTier,
    selectedOptionalIds,
  });
  const now = new Date().toISOString();
  const note = input.note?.trim() ? input.note.trim() : null;
  const recorderName = input.recorderName.trim() || "Office";
  const next = {
    ...withSelections,
    status: "accepted",
    acceptedAt: now,
    declinedAt: null,
    approvedVia: "office" as const,
    approvedByUserId: input.approvedByUserId,
    approvedMethod: method,
    approvedByName,
    approvalNote: note,
    recordedByName: recorderName,
    activity: [
      ...withSelections.activity,
      {
        id: `act_${now}`,
        at: now,
        label: quoteApprovalActivityLabel(method, approvedByName),
      },
    ],
    updatedAt: now,
  };
  return { ok: true, quote: next };
}
