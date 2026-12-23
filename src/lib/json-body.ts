/**
 * Cap JSON request bodies before parse. Image/OCR routes send base64 and
 * keep a higher cap that still sits above their existing file-size guards.
 */

export const DEFAULT_JSON_BODY_MAX_BYTES = 256 * 1024;
export const ASK_JSON_BODY_MAX_BYTES = 512 * 1024;
export const LARGE_JSON_BODY_MAX_BYTES = 12 * 1024 * 1024;
export const WEBHOOK_JSON_BODY_MAX_BYTES = 1024 * 1024;

export class JsonBodyError extends Error {
  readonly status: 400 | 413;

  constructor(message: string, status: 400 | 413) {
    super(message);
    this.name = "JsonBodyError";
    this.status = status;
  }
}

export function isJsonBodyTooLarge(error: unknown): boolean {
  return error instanceof JsonBodyError && error.status === 413;
}

export function jsonBodyTooLargePayload(): { ok: false; error: string } {
  return { ok: false, error: "Request body is too large" };
}

export async function readRequestTextCapped(
  request: Request,
  maxBytes: number = DEFAULT_JSON_BODY_MAX_BYTES,
): Promise<string> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new JsonBodyError("Request body is too large", 413);
  }

  if (!request.body) {
    const text = await request.text();
    if (new TextEncoder().encode(text).length > maxBytes) {
      throw new JsonBodyError("Request body is too large", 413);
    }
    return text;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        /* already closed */
      }
      throw new JsonBodyError("Request body is too large", 413);
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

export async function readJsonBody(
  request: Request,
  maxBytes: number = DEFAULT_JSON_BODY_MAX_BYTES,
): Promise<unknown> {
  const text = await readRequestTextCapped(request, maxBytes);
  if (!text.trim()) {
    throw new JsonBodyError("Invalid JSON", 400);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new JsonBodyError("Invalid JSON", 400);
  }
}

/** Empty or invalid JSON becomes {}. Oversized bodies still throw 413. */
export async function readJsonBodyOrEmpty(
  request: Request,
  maxBytes: number = DEFAULT_JSON_BODY_MAX_BYTES,
): Promise<unknown> {
  try {
    return await readJsonBody(request, maxBytes);
  } catch (error) {
    if (isJsonBodyTooLarge(error)) throw error;
    return {};
  }
}
