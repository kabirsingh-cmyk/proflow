import { extractBearer } from "@/lib/agent/crypto";
import {
  authenticateAgent,
  setDispatchStatus,
} from "@/lib/agent/dispatch-service";
import { jsonError, jsonOk } from "@/lib/agent/http";
import type { StatusRequest } from "@/lib/agent/types";

/** POST /api/agent/v1/dispatch/status — job-loop status mutation. */
export async function POST(request: Request) {
  const auth = await authenticateAgent(
    extractBearer(request.headers.get("authorization")),
  );
  if (!auth.ok) return jsonError(auth.error, auth.status);

  let body: StatusRequest;
  try {
    body = (await request.json()) as StatusRequest;
  } catch {
    return jsonError("Invalid JSON body", 400);
  }

  try {
    const result = await setDispatchStatus(auth, body);
    return jsonOk({ ok: true, job: result.job });
  } catch (error) {
    const message = error instanceof Error ? error.message : "status_failed";
    const status =
      error && typeof error === "object" && "status" in error
        ? Number((error as { status: number }).status)
        : 500;
    return jsonError(message, status);
  }
}
