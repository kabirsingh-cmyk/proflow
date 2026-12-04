import { extractBearer } from "@/lib/agent/crypto";
import {
  assignDispatchJob,
  authenticateAgent,
} from "@/lib/agent/dispatch-service";
import { jsonError, jsonOk } from "@/lib/agent/http";
import type { AssignRequest } from "@/lib/agent/types";

/** POST /api/agent/v1/dispatch/assign — assign / rebalance / unassign a job. */
export async function POST(request: Request) {
  const auth = await authenticateAgent(
    extractBearer(request.headers.get("authorization")),
  );
  if (!auth.ok) return jsonError(auth.error, auth.status);

  let body: AssignRequest;
  try {
    body = (await request.json()) as AssignRequest;
  } catch {
    return jsonError("Invalid JSON body", 400);
  }

  try {
    const result = await assignDispatchJob(auth, body);
    return jsonOk({
      ok: true,
      job: result.job,
      conflicts: result.conflicts,
      boardDate: result.boardDate,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "assign_failed";
    const status =
      error && typeof error === "object" && "status" in error
        ? Number((error as { status: number }).status)
        : 500;
    const conflicts =
      error && typeof error === "object" && "conflicts" in error
        ? (error as { conflicts: unknown }).conflicts
        : undefined;
    return jsonError(message, status, conflicts ? { conflicts } : undefined);
  }
}
