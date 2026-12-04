import { extractBearer } from "@/lib/agent/crypto";
import { jsonError, jsonOk, todayIsoDate } from "@/lib/agent/http";
import {
  authenticateAgent,
  getDispatchBoard,
} from "@/lib/agent/dispatch-service";

/** GET /api/agent/v1/dispatch/board?date=YYYY-MM-DD */
export async function GET(request: Request) {
  const auth = await authenticateAgent(
    extractBearer(request.headers.get("authorization")),
  );
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const url = new URL(request.url);
  const date = url.searchParams.get("date") || todayIsoDate();

  try {
    const board = await getDispatchBoard(auth, date);
    return jsonOk({ ok: true, board });
  } catch (error) {
    const message = error instanceof Error ? error.message : "board_failed";
    const status =
      error && typeof error === "object" && "status" in error
        ? Number((error as { status: number }).status)
        : 500;
    return jsonError(message, status);
  }
}
