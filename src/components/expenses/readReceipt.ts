import {
  expenseSamplesAllowed,
  type Expense,
  type ExpenseLineHint,
} from "@/lib/expenses";
import {
  RECEIPT_READ_FAILED,
  receiptFileAllowed,
  receiptMimeType,
  shouldSkipReceiptRead,
  shrinkReceiptForRead,
} from "@/lib/expense-receipt";
import { receiptDateForSave } from "@/lib/expense-month";
import { todayIsoDate } from "@/lib/schedule";

export type ReceiptRead = {
  vendor: string;
  expenseDate: string;
  totalCents: number;
  currency: string;
  lineHints: ExpenseLineHint[];
  rawEntities: Expense["rawEntities"];
  ocrMode: "live" | "demo" | "manual";
  error: string | null;
  fileName: string;
  mimeType: string;
};

type ParsedPayload = {
  ok: boolean;
  vendor?: string;
  expenseDate?: string | null;
  totalCents?: number | null;
  currency?: string;
  lineHints?: ExpenseLineHint[];
  rawEntities?: Expense["rawEntities"];
  mode?: "live" | "demo";
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

function blankRead(
  file: File,
  error: string | null,
): ReceiptRead {
  return {
    vendor: "",
    expenseDate: todayIsoDate(),
    totalCents: 0,
    currency: "USD",
    lineHints: [],
    rawEntities: null,
    ocrMode: "manual",
    error,
    fileName: file.name,
    mimeType: receiptMimeType(file.name, file.type),
  };
}

/** Read a receipt. A failed read still returns blank fields so the person can type them. */
export async function readExpenseReceipt(file: File): Promise<ReceiptRead> {
  const blocked = receiptFileAllowed(file);
  if (blocked) {
    return blankRead(file, blocked);
  }
  try {
    const copy = await shrinkReceiptForRead(file);
    if (shouldSkipReceiptRead({ shrunk: copy.shrunk, byteLength: copy.blob.size })) {
      return blankRead(file, RECEIPT_READ_FAILED);
    }
    const base64 = await blobToBase64(copy.blob);
    const res = await fetch("/api/google/document-ai/expense", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contentBase64: base64,
        mimeType: copy.mimeType,
        fileName: file.name,
        allowDemo: expenseSamplesAllowed(),
      }),
    });
    const data = (await res.json()) as ParsedPayload;
    if (!res.ok || !data.ok) return blankRead(file, RECEIPT_READ_FAILED);
    if (data.mode === "demo" && !expenseSamplesAllowed()) {
      return blankRead(file, RECEIPT_READ_FAILED);
    }
    const foundNothing =
      !data.vendor && data.totalCents == null && !(data.lineHints || []).length;
    return {
      vendor: data.vendor || "",
      expenseDate: receiptDateForSave(data.expenseDate, todayIsoDate()),
      totalCents: data.totalCents ?? 0,
      currency: data.currency || "USD",
      lineHints: data.lineHints || [],
      rawEntities: data.rawEntities || null,
      ocrMode: foundNothing ? "manual" : data.mode || "live",
      error: foundNothing ? RECEIPT_READ_FAILED : null,
      fileName: file.name,
      mimeType: receiptMimeType(file.name, file.type),
    };
  } catch {
    return blankRead(file, RECEIPT_READ_FAILED);
  }
}
