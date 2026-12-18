/** Sales pipeline kanban — assessments + quotes as drag columns (no external APIs). */

import {
  ASSESSMENT_STATUS_LABELS,
  assessmentListMeta,
  createPhotoToken,
  upsertAssessment,
  type Assessment,
  type AssessmentStatus,
} from "@/lib/assessments";
import {
  displayName,
  siteLabel,
  type Customer,
} from "@/lib/customers";
import {
  appendActivity,
  effectiveStatus,
  formatMoney,
  formatQuoteNumber,
  markQuoteAccepted,
  markQuoteDeclined,
  markQuoteSent,
  markQuoteVoid,
  quoteTotalCents,
  statusLabel,
  upsertQuote,
  type Quote,
  type QuoteStatus,
} from "@/lib/quotes";

export type PipelineKind = "assessment" | "quote";

export type PipelineColumnId =
  | "assess_new"
  | "assess_collecting"
  | "assess_ready"
  | "quote_draft"
  | "quote_sent"
  | "quote_won"
  | "closed";

export type PipelineBoardFilter = "all" | "assessments" | "quotes";

export type PipelineCard = {
  id: string;
  kind: PipelineKind;
  columnId: PipelineColumnId;
  href: string;
  title: string;
  subtitle: string;
  meta: string;
  amountLabel: string | null;
  statusLabel: string;
  updatedAt: string;
};

export type PipelineColumnDef = {
  id: PipelineColumnId;
  label: string;
  hint: string;
  accepts: PipelineKind[];
  tone: "mint" | "sand" | "lime" | "teal" | "ink" | "muted";
};

/** Left→right sales funnel shared by Combined / filtered boards. */
export const PIPELINE_COLUMNS: PipelineColumnDef[] = [
  {
    id: "assess_new",
    label: "New assessment",
    hint: "Drafts before ask or visit",
    accepts: ["assessment"],
    tone: "mint",
  },
  {
    id: "assess_collecting",
    label: "Collecting",
    hint: "Photos or on-site booked",
    accepts: ["assessment"],
    tone: "sand",
  },
  {
    id: "assess_ready",
    label: "Ready to quote",
    hint: "Assessment complete",
    accepts: ["assessment"],
    tone: "lime",
  },
  {
    id: "quote_draft",
    label: "Quote draft",
    hint: "Pricing in progress",
    accepts: ["quote"],
    tone: "mint",
  },
  {
    id: "quote_sent",
    label: "Sent",
    hint: "Awaiting customer",
    accepts: ["quote"],
    tone: "teal",
  },
  {
    id: "quote_won",
    label: "Won",
    hint: "Accepted",
    accepts: ["quote"],
    tone: "ink",
  },
  {
    id: "closed",
    label: "Closed",
    hint: "Declined · expired · void · cancelled",
    accepts: ["assessment", "quote"],
    tone: "muted",
  },
];

export function columnsForFilter(
  filter: PipelineBoardFilter,
): PipelineColumnDef[] {
  if (filter === "assessments") {
    return PIPELINE_COLUMNS.filter(
      (col) =>
        col.accepts.includes("assessment") &&
        (col.id.startsWith("assess_") || col.id === "closed"),
    );
  }
  if (filter === "quotes") {
    return PIPELINE_COLUMNS.filter(
      (col) =>
        col.accepts.includes("quote") &&
        (col.id.startsWith("quote_") || col.id === "closed"),
    );
  }
  return PIPELINE_COLUMNS;
}

export function assessmentColumnId(
  status: AssessmentStatus,
): PipelineColumnId {
  switch (status) {
    case "draft":
      return "assess_new";
    case "waiting_on_customer":
    case "visit_scheduled":
      return "assess_collecting";
    case "completed":
      return "assess_ready";
    case "cancelled":
    default:
      return "closed";
  }
}

export function quoteColumnId(
  quote: Quote,
  today?: string,
): PipelineColumnId {
  const status = effectiveStatus(quote, today);
  switch (status) {
    case "draft":
      return "quote_draft";
    case "sent":
      return "quote_sent";
    case "accepted":
      return "quote_won";
    case "declined":
    case "expired":
    case "void":
    default:
      return "closed";
  }
}

function customerSiteLines(
  customerId: string,
  siteId: string,
  customers: Customer[],
): { title: string; site: string } {
  const customer = customers.find((item) => item.id === customerId);
  const site = customer?.sites.find((item) => item.id === siteId);
  return {
    title: customer ? displayName(customer) : "Unknown customer",
    site: site ? siteLabel(site) : "No site",
  };
}

export function assessmentToCard(
  assessment: Assessment,
  customers: Customer[],
): PipelineCard {
  const { title, site } = customerSiteLines(
    assessment.customerId,
    assessment.siteId,
    customers,
  );
  return {
    id: assessment.id,
    kind: "assessment",
    columnId: assessmentColumnId(assessment.status),
    href: `/assessments/${assessment.id}`,
    title,
    subtitle: site,
    meta: assessmentListMeta(assessment),
    amountLabel: null,
    statusLabel: ASSESSMENT_STATUS_LABELS[assessment.status],
    updatedAt: assessment.updatedAt,
  };
}

export function quoteToCard(
  quote: Quote,
  customers: Customer[],
  today?: string,
): PipelineCard {
  const status = effectiveStatus(quote, today);
  const { title, site } = customerSiteLines(
    quote.customerId,
    quote.siteId,
    customers,
  );
  const heading =
    quote.title && quote.title !== "New quote"
      ? quote.title
      : formatQuoteNumber(quote.number);
  return {
    id: quote.id,
    kind: "quote",
    columnId: quoteColumnId(quote, today),
    href: `/quotes/${quote.id}`,
    title: heading,
    subtitle: `${title} · ${site}`,
    meta: `${formatQuoteNumber(quote.number)} · ${statusLabel(status)}`,
    amountLabel: formatMoney(quoteTotalCents(quote)),
    statusLabel: statusLabel(status),
    updatedAt: quote.updatedAt,
  };
}

export function buildPipelineCards(input: {
  assessments: Assessment[];
  quotes: Quote[];
  customers: Customer[];
  filter: PipelineBoardFilter;
  today?: string;
}): PipelineCard[] {
  const { assessments, quotes, customers, filter, today } = input;
  const cards: PipelineCard[] = [];
  if (filter !== "quotes") {
    for (const assessment of assessments) {
      cards.push(assessmentToCard(assessment, customers));
    }
  }
  if (filter !== "assessments") {
    for (const quote of quotes) {
      cards.push(quoteToCard(quote, customers, today));
    }
  }
  return cards.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function cardsByColumn(
  cards: PipelineCard[],
  columns: PipelineColumnDef[],
): Record<PipelineColumnId, PipelineCard[]> {
  const map = Object.fromEntries(
    columns.map((col) => [col.id, [] as PipelineCard[]]),
  ) as Record<PipelineColumnId, PipelineCard[]>;
  for (const card of cards) {
    const bucket = map[card.columnId];
    if (bucket) bucket.push(card);
  }
  return map;
}

export type PipelineSummary = {
  openAssessments: number;
  openQuotes: number;
  openQuoteCents: number;
  wonCents: number;
  sentCount: number;
};

export function pipelineBoardSummary(
  assessments: Assessment[],
  quotes: Quote[],
  today?: string,
): PipelineSummary {
  const openAssessments = assessments.filter(
    (item) =>
      item.status === "draft" ||
      item.status === "waiting_on_customer" ||
      item.status === "visit_scheduled",
  ).length;

  let openQuotes = 0;
  let openQuoteCents = 0;
  let wonCents = 0;
  let sentCount = 0;

  for (const quote of quotes) {
    const status = effectiveStatus(quote, today);
    const total = quoteTotalCents(quote);
    if (status === "draft" || status === "sent") {
      openQuotes += 1;
      openQuoteCents += total;
    }
    if (status === "sent") sentCount += 1;
    if (status === "accepted") wonCents += total;
  }

  return {
    openAssessments,
    openQuotes,
    openQuoteCents,
    wonCents,
    sentCount,
  };
}

function assessmentStatusForColumn(
  columnId: PipelineColumnId,
  current: Assessment,
): AssessmentStatus | null {
  switch (columnId) {
    case "assess_new":
      return "draft";
    case "assess_collecting":
      // Prefer existing collecting state; default to photo-wait.
      if (
        current.status === "waiting_on_customer" ||
        current.status === "visit_scheduled"
      ) {
        return current.status;
      }
      return current.method === "onsite" || current.visitJobId
        ? "visit_scheduled"
        : "waiting_on_customer";
    case "assess_ready":
      return "completed";
    case "closed":
      return "cancelled";
    default:
      return null;
  }
}

function quoteStatusForColumn(columnId: PipelineColumnId): QuoteStatus | null {
  switch (columnId) {
    case "quote_draft":
      return "draft";
    case "quote_sent":
      return "sent";
    case "quote_won":
      return "accepted";
    case "closed":
      return "declined";
    default:
      return null;
  }
}

export function columnAcceptsCard(
  column: PipelineColumnDef,
  card: PipelineCard,
): boolean {
  return column.accepts.includes(card.kind);
}

/** Apply a drag drop: mutate assessment/quote status via existing workspace writers. */
export function movePipelineCard(input: {
  card: PipelineCard;
  toColumnId: PipelineColumnId;
  assessments: Assessment[];
  quotes: Quote[];
}): { ok: true; toast: string } | { ok: false; toast: string } {
  const { card, toColumnId, assessments, quotes } = input;
  const column = PIPELINE_COLUMNS.find((item) => item.id === toColumnId);
  if (!column) {
    return { ok: false, toast: "Unknown column" };
  }
  if (!columnAcceptsCard(column, card)) {
    return {
      ok: false,
      toast:
        card.kind === "assessment"
          ? "Assessments stay in assessment columns"
          : "Quotes stay in quote columns",
    };
  }
  if (card.columnId === toColumnId) {
    return { ok: false, toast: "Already in this column" };
  }

  if (card.kind === "assessment") {
    const assessment = assessments.find((item) => item.id === card.id);
    if (!assessment) {
      return { ok: false, toast: "Assessment not found" };
    }
    const nextStatus = assessmentStatusForColumn(toColumnId, assessment);
    if (!nextStatus || nextStatus === assessment.status) {
      return { ok: false, toast: "No status change" };
    }
    const now = new Date().toISOString();
    const next: Assessment = {
      ...assessment,
      status: nextStatus,
      updatedAt: now,
    };
    if (
      nextStatus === "waiting_on_customer" &&
      !next.photoLinkToken &&
      next.method !== "onsite"
    ) {
      next.method = "photos";
      next.photoLinkToken = createPhotoToken();
      next.photoLinkCreatedAt = now;
      if (!next.photoQuestion.trim()) {
        next.photoQuestion = "Please send a few photos of the property.";
      }
    }
    if (nextStatus === "visit_scheduled" && !next.method) {
      next.method = "onsite";
    }
    upsertAssessment(next);
    return {
      ok: true,
      toast: `Moved to ${column.label}`,
    };
  }

  const quote = quotes.find((item) => item.id === card.id);
  if (!quote) {
    return { ok: false, toast: "Quote not found" };
  }
  const target = quoteStatusForColumn(toColumnId);
  if (!target) {
    return { ok: false, toast: "Quotes can’t land here" };
  }
  const current = effectiveStatus(quote);
  if (current === target) {
    return { ok: false, toast: "Already in this column" };
  }

  let next: Quote;
  if (target === "sent") {
    next = markQuoteSent(quote, quote.sentVia ?? "email");
  } else if (target === "accepted") {
    next = markQuoteAccepted(quote);
  } else if (target === "declined") {
    // Closed column: prefer void if already declined, else decline.
    next =
      current === "declined" || current === "expired"
        ? markQuoteVoid(quote)
        : markQuoteDeclined(quote);
  } else if (target === "draft") {
    next = appendActivity(
      {
        ...quote,
        status: "draft",
        acceptedAt: null,
        declinedAt: null,
        approvedVia: null,
        approvedByUserId: null,
        approvedMethod: null,
        approvedByName: null,
        approvalNote: null,
      },
      "Moved back to draft on sales board",
    );
  } else {
    next = markQuoteVoid(quote);
  }
  upsertQuote(next);
  return { ok: true, toast: `Moved to ${column.label}` };
}
