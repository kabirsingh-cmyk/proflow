/**
 * Document AI Expense Parser via Vercel OIDC → GCP Workload Identity Federation.
 * No JSON service-account keys.
 */

import { DocumentProcessorServiceClient } from "@google-cloud/documentai";
import { ExternalAccountClient, type ExternalAccountClientOptions } from "google-auth-library";
import { getVercelOidcToken } from "@vercel/oidc";
import {
  documentAiAudience,
  documentAiProcessorName,
  getDocumentAiEnv,
  isDocumentAiConfigured,
  type DocumentAiEnv,
} from "@/lib/google/document-ai-env";

export type ParsedExpenseLine = {
  description: string;
  amountCents: number | null;
  quantity: number | null;
  productCode: string;
};

export type ParsedExpenseFields = {
  vendor: string;
  expenseDate: string | null;
  totalCents: number | null;
  currency: string;
  lineHints: ParsedExpenseLine[];
  rawEntities: Array<{ type: string; mentionText: string; confidence: number | null }>;
  mode: "live" | "demo";
  warning?: string;
};

type EntityLike = {
  type?: string | null;
  mentionText?: string | null;
  confidence?: number | null;
  normalizedValue?: {
    text?: string | null;
    moneyValue?: { currencyCode?: string | null; units?: string | number | null; nanos?: number | null };
    dateValue?: { year?: number | null; month?: number | null; day?: number | null };
  } | null;
  properties?: EntityLike[] | null;
};

function moneyToCents(
  money:
    | { currencyCode?: string | null; units?: string | number | null; nanos?: number | null }
    | null
    | undefined,
  mentionText?: string | null,
): { cents: number | null; currency: string | null } {
  if (money) {
    const units = Number(money.units ?? 0);
    const nanos = Number(money.nanos ?? 0);
    if (Number.isFinite(units) || Number.isFinite(nanos)) {
      const cents = Math.round(units * 100 + nanos / 1e7);
      return {
        cents: Number.isFinite(cents) ? cents : null,
        currency: money.currencyCode?.trim() || null,
      };
    }
  }
  const fromText = parseMoneyText(mentionText);
  return { cents: fromText, currency: null };
}

function parseMoneyText(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9.,\-]/g, "").replace(/,/g, "");
  if (!cleaned) return null;
  const value = Number.parseFloat(cleaned);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100);
}

function dateFromEntity(entity: EntityLike): string | null {
  const dateValue = entity.normalizedValue?.dateValue;
  if (dateValue?.year && dateValue?.month && dateValue?.day) {
    const y = String(dateValue.year).padStart(4, "0");
    const m = String(dateValue.month).padStart(2, "0");
    const d = String(dateValue.day).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const text = (entity.normalizedValue?.text || entity.mentionText || "").trim();
  if (!text) return null;
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const us = text.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (us) {
    const month = us[1].padStart(2, "0");
    const day = us[2].padStart(2, "0");
    let year = us[3];
    if (year.length === 2) year = `20${year}`;
    return `${year}-${month}-${day}`;
  }
  return null;
}

function quantityFromText(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const value = Number.parseFloat(raw.replace(/[^0-9.]/g, ""));
  return Number.isFinite(value) ? value : null;
}

function parseLineItem(entity: EntityLike): ParsedExpenseLine {
  const props = entity.properties ?? [];
  const byType = (type: string) =>
    props.find((p) => (p.type || "").toLowerCase() === type.toLowerCase());

  const amountProp = byType("line_item/amount") || byType("amount");
  const descProp = byType("line_item/description") || byType("description");
  const qtyProp = byType("line_item/quantity") || byType("quantity");
  const codeProp = byType("line_item/product_code") || byType("product_code");

  const amount = moneyToCents(
    amountProp?.normalizedValue?.moneyValue,
    amountProp?.mentionText || entity.mentionText,
  );

  return {
    description: (
      descProp?.mentionText ||
      entity.mentionText ||
      ""
    ).trim(),
    amountCents: amount.cents,
    quantity: quantityFromText(qtyProp?.mentionText),
    productCode: (codeProp?.mentionText || "").trim(),
  };
}

export function parseExpenseEntities(entities: EntityLike[]): ParsedExpenseFields {
  const rawEntities = entities
    .filter((e) => e.type)
    .map((e) => ({
      type: e.type || "",
      mentionText: e.mentionText || "",
      confidence: typeof e.confidence === "number" ? e.confidence : null,
    }));

  let vendor = "";
  let expenseDate: string | null = null;
  let totalCents: number | null = null;
  let currency = "USD";
  const lineHints: ParsedExpenseLine[] = [];

  for (const entity of entities) {
    const type = (entity.type || "").toLowerCase();
    if (type === "supplier_name") {
      vendor = (entity.mentionText || "").trim() || vendor;
    } else if (type === "receipt_date" || type === "purchase_date") {
      expenseDate = dateFromEntity(entity) || expenseDate;
    } else if (type === "total_amount" || type === "net_amount") {
      const money = moneyToCents(
        entity.normalizedValue?.moneyValue,
        entity.mentionText,
      );
      if (money.cents != null) totalCents = money.cents;
      if (money.currency) currency = money.currency;
    } else if (type === "currency") {
      const code = (entity.normalizedValue?.text || entity.mentionText || "")
        .trim()
        .toUpperCase();
      if (code) currency = code.slice(0, 3);
    } else if (type === "line_item") {
      const line = parseLineItem(entity);
      if (line.description || line.amountCents != null) lineHints.push(line);
    }
  }

  if (totalCents == null && lineHints.length) {
    const sum = lineHints.reduce((acc, line) => acc + (line.amountCents ?? 0), 0);
    if (sum > 0) totalCents = sum;
  }

  return {
    vendor,
    expenseDate,
    totalCents,
    currency: currency || "USD",
    lineHints,
    rawEntities,
    mode: "live",
  };
}

function demoParse(fileName?: string): ParsedExpenseFields {
  return {
    vendor: "Johnstone Supply",
    expenseDate: new Date().toISOString().slice(0, 10),
    totalCents: 18645,
    currency: "USD",
    lineHints: [
      {
        description: "MERV-13 filter 20x25x2",
        amountCents: 4890,
        quantity: 6,
        productCode: "FLT-M13-2025",
      },
      {
        description: "RTU belt A54",
        amountCents: 2755,
        quantity: 2,
        productCode: "BLT-A54",
      },
      {
        description: "Shop supplies",
        amountCents: 11000,
        quantity: 1,
        productCode: "",
      },
    ],
    rawEntities: [
      { type: "supplier_name", mentionText: "Johnstone Supply", confidence: null },
      { type: "total_amount", mentionText: "$186.45", confidence: null },
    ],
    mode: "demo",
    warning: fileName
      ? `Document AI env/OIDC not available locally — demo parse for ${fileName}. Deployed Vercel uses WIF.`
      : "Document AI env/OIDC not available locally — demo parse. Deployed Vercel uses WIF.",
  };
}

async function buildAuthClient(env: DocumentAiEnv) {
  // google-auth ExternalAccountClient wants the //iam.googleapis.com/... form.
  const audience = documentAiAudience(env);
  // Vercel OIDC custom audience matches GCP provider Default audience (https://…).
  const oidcAudience = `https://iam.googleapis.com/projects/${env.projectNumber}/locations/global/workloadIdentityPools/${env.workloadIdentityPoolId}/providers/${env.workloadIdentityPoolProviderId}`;
  const options: ExternalAccountClientOptions = {
    type: "external_account",
    audience,
    subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    token_url: "https://sts.googleapis.com/v1/token",
    service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${env.serviceAccountEmail}:generateAccessToken`,
    scopes: ["https://www.googleapis.com/auth/cloud-platform"],
    subject_token_supplier: {
      getSubjectToken: async () => getVercelOidcToken({ audience: oidcAudience }),
    },
  };

  const authClient = ExternalAccountClient.fromJSON(options);
  if (!authClient) {
    throw new Error("Failed to create ExternalAccountClient for Document AI");
  }
  return authClient;
}

async function processRawDocument(input: {
  contentBase64: string;
  mimeType: string;
}): Promise<{
  entities: EntityLike[];
  text: string;
}> {
  const env = getDocumentAiEnv();
  if (!env || !isDocumentAiConfigured()) {
    throw new Error("Document AI env/OIDC not available");
  }

  const authClient = await buildAuthClient(env);
  const client = new DocumentProcessorServiceClient({
    authClient,
    apiEndpoint: `${env.location}-documentai.googleapis.com`,
  });

  const name = documentAiProcessorName(env);
  const [result] = await client.processDocument({
    name,
    rawDocument: {
      content: input.contentBase64,
      mimeType: input.mimeType || "image/jpeg",
    },
  });

  return {
    entities: (result.document?.entities ?? []) as EntityLike[],
    text: (result.document?.text || "").trim(),
  };
}

function isLocalOrOidcFailure(message: string): boolean {
  return (
    /oidc|VERCEL_OIDC|getVercelOidcToken|not available|ENOENT/i.test(message) ||
    process.env.VERCEL !== "1"
  );
}

export async function parseExpenseReceipt(input: {
  contentBase64: string;
  mimeType: string;
  fileName?: string;
}): Promise<ParsedExpenseFields> {
  if (!isDocumentAiConfigured()) {
    return demoParse(input.fileName);
  }

  try {
    const { entities } = await processRawDocument(input);
    const parsed = parseExpenseEntities(entities);
    if (!parsed.vendor && !parsed.totalCents && parsed.lineHints.length === 0) {
      return {
        ...demoParse(input.fileName),
        mode: "live",
        warning:
          "Document AI returned no expense fields — check the image and retry. First-call 403 can be IAM propagation.",
        rawEntities: parsed.rawEntities,
      };
    }
    return parsed;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Document AI failed";
    const is403 = /\b403\b|PERMISSION_DENIED|permission denied/i.test(message);
    const hint = is403
      ? " First-call 403 may be IAM propagation — retry after a few minutes."
      : "";
    // Local / missing OIDC → honest demo; deployed failures surface the error.
    if (isLocalOrOidcFailure(message)) {
      return {
        ...demoParse(input.fileName),
        warning: `${message}${hint}`,
      };
    }
    throw new Error(`${message}${hint}`);
  }
}

export type ExtractedDocumentText = {
  text: string;
  mode: "live" | "demo";
  warning?: string;
};

/** Demo OCR text shaped like a paper customer list (local / missing WIF). */
export function demoCustomerListText(fileName?: string): ExtractedDocumentText {
  return {
    text: [
      "Customer list",
      "Bay HVAC Partners — Jordan Lee — (415) 555-0177 — jordan@bayhvac.com — 900 Market St, San Francisco, CA 94102 — commercial",
      "Sam Patel — (408) 555-0112 — sam@patel.co — 12 Castro St, Mountain View, CA 94041 — residential",
      "North Bay Mechanical — Priya Shah — (707) 555-0144 — priya@nbmech.com — 44 Redwood Hwy, San Rafael, CA 94901 — commercial",
    ].join("\n"),
    mode: "demo",
    warning: fileName
      ? `Document AI env/OIDC not available locally — demo OCR text for ${fileName}. Deployed Vercel uses WIF.`
      : "Document AI env/OIDC not available locally — demo OCR text. Deployed Vercel uses WIF.",
  };
}

/**
 * OCR any image/PDF to plain text via the existing Document AI processor.
 * Reuses expense WIF setup; returns document.text (not expense entities).
 */
export async function extractDocumentText(input: {
  contentBase64: string;
  mimeType: string;
  fileName?: string;
}): Promise<ExtractedDocumentText> {
  if (!isDocumentAiConfigured()) {
    return demoCustomerListText(input.fileName);
  }

  try {
    const { text } = await processRawDocument(input);
    if (!text) {
      return {
        ...demoCustomerListText(input.fileName),
        mode: "live",
        warning:
          "Document AI returned no text — check the image/PDF and retry. First-call 403 can be IAM propagation.",
      };
    }
    return { text, mode: "live" };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Document AI failed";
    const is403 = /\b403\b|PERMISSION_DENIED|permission denied/i.test(message);
    const hint = is403
      ? " First-call 403 may be IAM propagation — retry after a few minutes."
      : "";
    if (isLocalOrOidcFailure(message)) {
      return {
        ...demoCustomerListText(input.fileName),
        warning: `${message}${hint}`,
      };
    }
    throw new Error(`${message}${hint}`);
  }
}
