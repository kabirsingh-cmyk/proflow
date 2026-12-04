import { extractBearer, isDemoKey } from "@/lib/agent/crypto";
import { demoHasKey, demoReset } from "@/lib/agent/demo-store";
import { jsonError, jsonOk } from "@/lib/agent/http";

/** POST /api/agent/v1/demo/reset — restore demo board seeds (demo keys only). */
export async function POST(request: Request) {
  const key = extractBearer(request.headers.get("authorization"));
  if (!key || (!isDemoKey(key) && !demoHasKey(key))) {
    return jsonError("Demo key required", 401);
  }
  demoReset();
  return jsonOk({ ok: true, reset: true });
}
