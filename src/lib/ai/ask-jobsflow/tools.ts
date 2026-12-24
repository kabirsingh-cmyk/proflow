/**
 * OpenAI tool schemas for Ask JobsFlow — fixed read set + create_proposal.
 * No free-form SQL. Payloads are executed as typed server functions.
 */

import type { OpenAiTool } from "@/lib/ai/openai";
import type { BackofficeProposalType } from "@/lib/backoffice/types";

/** Types with an Exception-desk confirm path today (see ExceptionDesk CONFIRMERS). */
export const ASK_CONFIRMABLE_TYPES: BackofficeProposalType[] = [
  "invoice.ready_propose",
  "invoice.followup_propose",
  "invoice.reply_triage",
  "quote.followup_propose",
  "quote.lines_propose",
  "quote.from_assessment_propose",
  "en_route.notify_propose",
  "timesheet.submit_propose",
  "parts.transfer_propose",
  "parts.po_hint_propose",
  "parts.job_pick_propose",
  "parts.return_visit_unlock_propose",
  "parts.catalogize_propose",
  "price.margin_drift",
  "expense.categorize_propose",
];

const pagingProps = {
  limit: {
    type: "number",
    description: "Max rows to return (default 25, hard cap 25)",
  },
  offset: {
    type: "number",
    description: "Rows to skip for paging (default 0)",
  },
} as const;

export const ASK_READ_TOOLS: OpenAiTool[] = [
  {
    type: "function",
    function: {
      name: "ar_aging",
      description:
        "Accounts receivable aging buckets for open invoices (current, 1–30, 31–60, 61–90, 90+ days past due). Each bucket reports invoiceCount and distinct customerCount (use customerCount for collections “how many customers” answers). Org-scoped. For per-customer totals (“who owes more than $X”), use customer_open_balances instead of summing this list.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          minBalanceCents: {
            type: "number",
            description: "Only include invoices with balance ≥ this (cents)",
          },
          ...pagingProps,
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "invoices_search",
      description:
        "Search invoices by status, customer name/id, number, or overdue-only. Returns capped rows with balances and links, plus distinct customerCount for unpaid/overdue collections questions. Do NOT use this to total how much each customer owes — use customer_open_balances instead.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: {
            type: "string",
            description: "Customer name fragment or invoice number",
          },
          customerId: { type: "string" },
          status: {
            type: "string",
            enum: ["draft", "sent", "paid", "overdue", "void", "unpaid"],
          },
          minBalanceCents: { type: "number" },
          overdueOnly: { type: "boolean" },
          ...pagingProps,
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "customer_open_balances",
      description:
        "Open AR balance totaled per customer (sum of remaining balances on sent/overdue invoices). Use for any per-customer money question: who owes the most, who owes more than $X, a named customer’s total open balance. Pages past the usual invoice row cap — never sum a truncated invoice list yourself.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          minBalanceCents: {
            type: "number",
            description:
              "Only return customers whose total open balance is ≥ this (cents). E.g. 50000 for $500.",
          },
          query: {
            type: "string",
            description: "Optional customer name fragment filter",
          },
          customerId: {
            type: "string",
            description: "Optional: focus on one customer id",
          },
          ...pagingProps,
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "jobs_search",
      description:
        "Search jobs/visits by status, tech, customer, date range, or text. Org-scoped.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string" },
          customerId: { type: "string" },
          assigneeId: {
            type: "string",
            description: "Team member id assigned to the job",
          },
          status: {
            type: "string",
            description:
              "Job status e.g. scheduled, en_route, in_progress, done, canceled",
          },
          dateFrom: {
            type: "string",
            description: "Inclusive YYYY-MM-DD",
          },
          dateTo: {
            type: "string",
            description: "Inclusive YYYY-MM-DD",
          },
          ...pagingProps,
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "customer_lookup",
      description:
        "Find customers by name, email, phone, or id. Includes cached unpaid balance and tags. For live open-AR totals per customer (or “who owes more than $X”), prefer customer_open_balances.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string" },
          customerId: { type: "string" },
          ...pagingProps,
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "quote_pipeline",
      description:
        "Quote pipeline summary and rows by status (draft/sent/accepted/declined).",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string" },
          customerId: { type: "string" },
          status: {
            type: "string",
            enum: ["draft", "sent", "accepted", "declined", "expired"],
          },
          ...pagingProps,
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "tech_utilization",
      description:
        "Per-tech job counts and completed visits in a date range (default: last 7 days).",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          dateFrom: { type: "string", description: "YYYY-MM-DD" },
          dateTo: { type: "string", description: "YYYY-MM-DD" },
          memberId: {
            type: "string",
            description: "Optional team member id to focus on one tech",
          },
          ...pagingProps,
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "price_book_search",
      description: "Search active price-book items by name, category, or type.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string" },
          itemType: {
            type: "string",
            enum: ["labor", "material", "other"],
          },
          category: { type: "string" },
          ...pagingProps,
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "revenue_by_period",
      description:
        "Cash revenue from payment rows (received_on) in a date range, including part-paid invoices. Optionally also include unpaid issued amounts by issue_date. Grouped by day/week/month. Pages past 500 rows.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          dateFrom: { type: "string", description: "YYYY-MM-DD" },
          dateTo: { type: "string", description: "YYYY-MM-DD" },
          groupBy: {
            type: "string",
            enum: ["day", "week", "month"],
            description: "Default month",
          },
          includeUnpaid: {
            type: "boolean",
            description:
              "Also add remaining balances of sent/overdue invoices issued in the same range. The balance is amount due now: lines including retention, plus tax, minus payments and credits (default false = cash/payments only)",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "retention_still_to_bill",
      description:
        "Retention still to bill for this shop: Held minus retention already billed on sent release invoices, never below zero. Pre-tax. Draft releases are not billed yet. This is not accounts receivable and is not overdue.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {},
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "equipment_at_site",
      description:
        "List equipment units for a customer and optional site (F6 equipment table).",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          customerId: { type: "string" },
          siteId: { type: "string" },
          query: {
            type: "string",
            description: "Manufacturer / model / serial fragment",
          },
          ...pagingProps,
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "proposals_pending",
      description:
        "List pending Exception-desk (backoffice) proposals for this org.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          skill: {
            type: "string",
            enum: [
              "en_route",
              "parts",
              "quote",
              "invoice",
              "expense",
              "timesheet",
              "price",
            ],
          },
          type: { type: "string" },
          ...pagingProps,
        },
        required: [],
      },
    },
  },
];

export const ASK_ACTION_TOOLS: OpenAiTool[] = [
  {
    type: "function",
    function: {
      name: "create_proposal",
      description:
        "Create a pending Exception-desk proposal for an existing confirm path. Never writes money/stock/email directly — office must Confirm. Only use types that already have confirmers. entityId must be the invoice, quote, job, assessment, or other entity the proposal is about. The server rebuilds the payload from live org data (or an eligible rulebook candidate); invented payloads are rejected.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          type: {
            type: "string",
            enum: ASK_CONFIRMABLE_TYPES,
            description: "Backoffice proposal type with a confirm path",
          },
          entityId: {
            type: "string",
            description:
              "Primary entity id (invoiceId, quoteId, jobId, etc.) matching that type",
          },
          reason: {
            type: "string",
            description: "Short office-readable reason (1–2 sentences)",
          },
          confidence: {
            type: "number",
            description: "0–1 confidence; typically 0.55–0.9",
          },
        },
        required: ["type", "entityId", "reason"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "suggest_navigate",
      description:
        "Suggest an in-app path the user can open (e.g. /invoices/inv_…, /?tab=insights#exception-desk). Does not navigate automatically.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          path: {
            type: "string",
            description: "App-relative path starting with /",
          },
          label: {
            type: "string",
            description: "Short link label",
          },
        },
        required: ["path"],
      },
    },
  },
];

export const ASK_JOBSFLOW_TOOLS: OpenAiTool[] = [
  ...ASK_READ_TOOLS,
  ...ASK_ACTION_TOOLS,
];
