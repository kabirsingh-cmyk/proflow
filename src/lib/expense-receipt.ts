/** Receipt file helpers for expense saves. */

export const RECEIPT_READ_MAX_EDGE = 2000;
export const RECEIPT_READ_SKIP_BYTES = 3 * 1024 * 1024;
export const RECEIPT_SAVE_MAX_BYTES = 10 * 1024 * 1024;
export const RECEIPT_READ_FAILED =
  "We couldn't read this receipt. Fill in what you can.";

const SAVE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
]);

export function receiptExtension(fileName: string, mimeType: string): string {
  const fromName = fileName.split(".").pop()?.toLowerCase() || "";
  if (/^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  if (mimeType === "application/pdf") return "pdf";
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  if (mimeType === "image/heic") return "heic";
  if (mimeType === "image/heif") return "heif";
  return "jpg";
}

export function receiptPath(opts: {
  workspaceId: string;
  userId: string;
  expenseId: string;
  random: string;
  ext: string;
}): string {
  return `${opts.workspaceId}/${opts.userId}/${opts.expenseId}-${opts.random}.${opts.ext}`;
}

export function receiptFileAllowed(file: { size: number; type: string }): string | null {
  if (file.size > RECEIPT_SAVE_MAX_BYTES) return "That file is over 10 MB.";
  if (file.type && !SAVE_TYPES.has(file.type) && !file.type.startsWith("image/")) {
    return "Use a photo or a PDF.";
  }
  return null;
}

export function readCopySize(
  width: number,
  height: number,
  maxEdge = RECEIPT_READ_MAX_EDGE,
): { width: number; height: number } {
  const longSide = Math.max(width, height);
  if (longSide <= maxEdge || longSide <= 0) return { width, height };
  const scale = maxEdge / longSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function shouldSkipReceiptRead(opts: {
  shrunk: boolean;
  byteLength: number;
}): boolean {
  return !opts.shrunk && opts.byteLength > RECEIPT_READ_SKIP_BYTES;
}

export function browserCanShowReceipt(mimeType: string | null | undefined): boolean {
  return mimeType === "image/jpeg" || mimeType === "image/png" || mimeType === "image/webp";
}

/** Smaller JPEG for reading. The original file is what gets saved. */
export async function shrinkReceiptForRead(file: File): Promise<{
  blob: Blob;
  mimeType: string;
  shrunk: boolean;
}> {
  if (!file.type.startsWith("image/") || file.type === "image/heic" || file.type === "image/heif") {
    return { blob: file, mimeType: file.type || "application/octet-stream", shrunk: false };
  }
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    return { blob: file, mimeType: file.type, shrunk: false };
  }
  try {
    const bitmap = await createImageBitmap(file);
    const size = readCopySize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return { blob: file, mimeType: file.type, shrunk: false };
    }
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((next) => resolve(next), "image/jpeg", 0.82);
    });
    if (!blob) return { blob: file, mimeType: file.type, shrunk: false };
    return { blob, mimeType: "image/jpeg", shrunk: true };
  } catch {
    return { blob: file, mimeType: file.type || "image/jpeg", shrunk: false };
  }
}
