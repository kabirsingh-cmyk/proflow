/**
 * Photo / PDF / plain-text customer list → proposed import rows.
 * Images: OpenAI vision (data-plate pattern). PDFs: Document AI OCR → LLM.
 * Propose only — human confirms before addCustomersBulk.
 */

import { runAi } from "@/lib/ai/run";
import {
  CUSTOMER_IMPORT_FEATURE,
  CUSTOMER_IMPORT_PROMPT_VERSION,
  demoCustomerImportRows,
  parseCustomerImportJson,
  type CustomerImportMode,
  type CustomerImportRow,
} from "@/lib/ai/customer-import-types";
import { isOpenAiConfigured } from "@/lib/ai/env";
import type { CsvRow } from "@/lib/customers";
import {
  demoCustomerListText,
  extractDocumentText,
} from "@/lib/google/document-ai";

export {
  CUSTOMER_IMPORT_FEATURE,
  CUSTOMER_IMPORT_PROMPT_VERSION,
  demoCustomerImportRows,
  normalizeCustomerImportRow,
  parseCustomerImportJson,
  type CustomerImportMode,
  type CustomerImportRow,
} from "@/lib/ai/customer-import-types";

export type CustomerImportResult =
  | {
      ok: true;
      rows: CustomerImportRow[];
      mode: CustomerImportMode;
      aiRunId: string | null;
      model: string | null;
      ocrMode?: "live" | "demo";
      warning?: string;
    }
  | { ok: false; reason: string; aiRunId: string | null };

const ROW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    companyName: { type: "string" },
    customerType: {
      type: "string",
      enum: ["residential", "commercial"],
    },
    firstName: { type: "string" },
    lastName: { type: "string" },
    phone: { type: "string" },
    email: { type: "string" },
    line1: { type: "string" },
    city: { type: "string" },
    state: { type: "string" },
    zip: { type: "string" },
  },
  required: [
    "companyName",
    "customerType",
    "firstName",
    "lastName",
    "phone",
    "email",
    "line1",
    "city",
    "state",
    "zip",
  ],
} as const;

const LIST_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    customers: {
      type: "array",
      items: ROW_SCHEMA,
    },
  },
  required: ["customers"],
} as const;

const SYSTEM_PROMPT = [
  "You extract customer / client contact rows from a list (CSV-like table, paper list, PDF export, or screenshot).",
  "Return only people or companies clearly present — never invent contacts.",
  "Prefer empty string over guessing phone, email, or address parts.",
  "customerType: commercial when the row is a business / LLC / Inc / company account; otherwise residential.",
  "If a full person name is in one field, split into firstName (first word) and lastName (rest).",
  "Business names with LLC, Inc, Company, HOA, Mechanical, HVAC, Partners stay in companyName; leave first/last empty unless a contact person is listed separately.",
  "phone: digits as written; email: only if an @ address is visible; address → line1 / city / state / zip when separable.",
  "Skip header rows, totals, and blank lines.",
].join(" ");

export function customerImportRowsToCsvRows(
  rows: CustomerImportRow[],
): CsvRow[] {
  return rows.map((row) => ({ ...row }));
}

async function structureFromText(opts: {
  organizationId: string;
  text: string;
  createdBy?: string | null;
  fileName?: string;
}): Promise<CustomerImportResult> {
  if (!isOpenAiConfigured()) {
    return {
      ok: true,
      rows: demoCustomerImportRows(),
      mode: "demo",
      aiRunId: null,
      model: null,
      warning: opts.fileName
        ? `OPENAI_API_KEY missing — demo customers for ${opts.fileName}.`
        : "OPENAI_API_KEY missing — demo customers.",
    };
  }

  const clipped = opts.text.slice(0, 60_000);
  const result = await runAi({
    feature: CUSTOMER_IMPORT_FEATURE,
    promptVersion: CUSTOMER_IMPORT_PROMPT_VERSION,
    organizationId: opts.organizationId,
    entityType: "customer_import",
    entityId: null,
    createdBy: opts.createdBy ?? null,
    temperature: 0,
    requireJson: true,
    jsonSchema: {
      name: "customer_import_list",
      description:
        "Customer contact rows extracted from an uploaded list. Never invent people.",
      schema: LIST_SCHEMA as unknown as Record<string, unknown>,
      strict: true,
    },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          "Extract every customer/contact row from this OCR / file text.",
          opts.fileName ? `File name: ${opts.fileName}` : "",
          "",
          clipped,
        ]
          .filter(Boolean)
          .join("\n"),
      },
    ],
  });

  if (!result.ok) {
    return { ok: false, reason: result.reason, aiRunId: result.aiRunId };
  }

  const rows = parseCustomerImportJson(result.json);
  if (!rows || rows.length === 0) {
    return {
      ok: false,
      reason: "empty_customer_rows",
      aiRunId: result.aiRunId,
    };
  }

  return {
    ok: true,
    rows,
    mode: "live",
    aiRunId: result.aiRunId,
    model: result.model,
  };
}

async function structureFromImage(opts: {
  organizationId: string;
  imageDataUrl: string;
  createdBy?: string | null;
  fileName?: string;
}): Promise<CustomerImportResult> {
  if (!isOpenAiConfigured()) {
    return {
      ok: true,
      rows: demoCustomerImportRows(),
      mode: "demo",
      aiRunId: null,
      model: null,
      warning: opts.fileName
        ? `OPENAI_API_KEY missing — demo customers for ${opts.fileName}.`
        : "OPENAI_API_KEY missing — demo customers.",
    };
  }

  const result = await runAi({
    feature: CUSTOMER_IMPORT_FEATURE,
    promptVersion: CUSTOMER_IMPORT_PROMPT_VERSION,
    organizationId: opts.organizationId,
    entityType: "customer_import",
    entityId: null,
    createdBy: opts.createdBy ?? null,
    imageCount: 1,
    temperature: 0,
    requireJson: true,
    jsonSchema: {
      name: "customer_import_list",
      description:
        "Customer contact rows extracted from a photo of a list. Never invent people.",
      schema: LIST_SCHEMA as unknown as Record<string, unknown>,
      strict: true,
    },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: opts.fileName
              ? `Extract every customer/contact row from this photo of a list (${opts.fileName}).`
              : "Extract every customer/contact row from this photo of a list.",
          },
          {
            type: "image_url",
            image_url: { url: opts.imageDataUrl, detail: "high" },
          },
        ],
      },
    ],
  });

  if (!result.ok) {
    return { ok: false, reason: result.reason, aiRunId: result.aiRunId };
  }

  const rows = parseCustomerImportJson(result.json);
  if (!rows || rows.length === 0) {
    return {
      ok: false,
      reason: "empty_customer_rows",
      aiRunId: result.aiRunId,
    };
  }

  return {
    ok: true,
    rows,
    mode: "live",
    aiRunId: result.aiRunId,
    model: result.model,
  };
}

/**
 * Extract customer rows from an uploaded document.
 * - image/* → vision (or demo)
 * - application/pdf → Document AI OCR → LLM
 * - text/plain → LLM on text
 */
export async function extractCustomersFromDocument(opts: {
  organizationId: string;
  contentBase64: string;
  mimeType: string;
  fileName?: string;
  createdBy?: string | null;
}): Promise<CustomerImportResult> {
  const mime = (opts.mimeType || "image/jpeg").toLowerCase();
  const warnings: string[] = [];

  if (mime === "text/plain" || mime === "text/csv") {
    let text = "";
    try {
      text = Buffer.from(opts.contentBase64, "base64").toString("utf8");
    } catch {
      return { ok: false, reason: "invalid_text_payload", aiRunId: null };
    }
    if (mime === "text/csv") {
      // Caller usually parses CSV client-side; still allow API path.
      const structured = await structureFromText({
        organizationId: opts.organizationId,
        text,
        createdBy: opts.createdBy,
        fileName: opts.fileName,
      });
      return structured;
    }
    return structureFromText({
      organizationId: opts.organizationId,
      text,
      createdBy: opts.createdBy,
      fileName: opts.fileName,
    });
  }

  if (mime === "application/pdf") {
    const ocr = await extractDocumentText({
      contentBase64: opts.contentBase64,
      mimeType: mime,
      fileName: opts.fileName,
    });
    if (ocr.warning) warnings.push(ocr.warning);
    if (ocr.mode === "demo" && !isOpenAiConfigured()) {
      return {
        ok: true,
        rows: demoCustomerImportRows(),
        mode: "demo",
        aiRunId: null,
        model: null,
        ocrMode: ocr.mode,
        warning: warnings.join(" "),
      };
    }
    const structured = await structureFromText({
      organizationId: opts.organizationId,
      text: ocr.text || demoCustomerListText(opts.fileName).text,
      createdBy: opts.createdBy,
      fileName: opts.fileName,
    });
    if (!structured.ok) return structured;
    return {
      ...structured,
      mode: structured.mode === "demo" || ocr.mode === "demo" ? "demo" : "live",
      ocrMode: ocr.mode,
      warning: [structured.warning, ...warnings].filter(Boolean).join(" ") || undefined,
    };
  }

  if (mime.startsWith("image/")) {
    const imageDataUrl = `data:${mime};base64,${opts.contentBase64}`;
    const structured = await structureFromImage({
      organizationId: opts.organizationId,
      imageDataUrl,
      createdBy: opts.createdBy,
      fileName: opts.fileName,
    });
    return structured;
  }

  return { ok: false, reason: "unsupported_type", aiRunId: null };
}
