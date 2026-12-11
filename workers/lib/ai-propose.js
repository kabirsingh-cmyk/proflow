/**
 * Optional OpenAI selection over sweep candidates.
 *
 * Safety (Kabir / Claude):
 * - Only creates pending backoffice_proposals via the existing reconcile path
 *   (caller still confirms on Exception desk — never emails/invoices here).
 * - Every tenant query stays organization_id-filtered (service role).
 * - Reuses fingerprints; never overwrites decided rows.
 *
 * Without OPENAI_API_KEY: returns all candidates (heuristic behavior unchanged).
 */

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";

export function getOpenAiApiKey() {
  return (
    process.env.OPENAI_API_KEY?.trim() ||
    process.env.openai_api_key?.trim() ||
    // Render short alias (Kabir)
    process.env.openai_api?.trim() ||
    ""
  );
}

export function isOpenAiConfigured() {
  return Boolean(getOpenAiApiKey());
}

export function getAiModel() {
  return process.env.AI_MODEL?.trim() || "gpt-4o-mini";
}

/**
 * Ask OpenAI which candidate fingerprints are worth proposing.
 * On any failure, returns the full list (safe fallback to heuristics).
 */
export async function selectCandidatesWithAi(opts) {
  const { orgId, type, candidates, log, max = 8 } = opts;
  if (!isOpenAiConfigured() || !candidates.length) return candidates;

  const byFp = new Map(candidates.map((c) => [c.fingerprint, c]));
  const catalog = candidates
    .map(
      (c) =>
        `- fingerprint=${c.fingerprint}\n  ${c.payload?.title ?? c.reason}`,
    )
    .join("\n");

  let res;
  try {
    res = await fetch(OPENAI_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${getOpenAiApiKey()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: getAiModel(),
        temperature: 0.2,
        tools: [
          {
            type: "function",
            function: {
              name: "select_proposals",
              description:
                "Select which pending Backoffice exceptions the office should see. Only use fingerprints from the list.",
              parameters: {
                type: "object",
                additionalProperties: false,
                properties: {
                  fingerprints: {
                    type: "array",
                    items: { type: "string" },
                    description: "Exact fingerprints to propose (max 8)",
                  },
                },
                required: ["fingerprints"],
              },
            },
          },
        ],
        tool_choice: {
          type: "function",
          function: { name: "select_proposals" },
        },
        messages: [
          {
            role: "system",
            content:
              "You are the Jobsflow Backoffice Agent. Pick only the exceptions worth an office Confirm. You never send email, create invoices, or move stock — you only choose pending proposals. Prefer billing and follow-ups that save office time. Skip noise.",
          },
          {
            role: "user",
            content: `Org ${orgId} · type ${type} · candidates (${candidates.length}):\n${catalog}\n\nSelect up to ${max} fingerprints.`,
          },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (err) {
    log("warn", "ai_propose_fetch_failed", {
      orgId,
      type,
      error: err instanceof Error ? err.message : String(err),
    });
    return candidates;
  }

  const json = await res.json().catch(() => null);
  if (!res.ok) {
    log("warn", "ai_propose_http_failed", {
      orgId,
      type,
      status: res.status,
      error: json?.error?.message ?? null,
    });
    return candidates;
  }

  const call = json?.choices?.[0]?.message?.tool_calls?.[0];
  if (!call || call.function?.name !== "select_proposals") {
    log("warn", "ai_propose_no_tool_call", { orgId, type });
    return candidates;
  }

  let args;
  try {
    args = JSON.parse(call.function.arguments || "{}");
  } catch {
    return candidates;
  }

  const fps = Array.isArray(args.fingerprints) ? args.fingerprints : [];
  const selected = [];
  const seen = new Set();
  for (const fp of fps) {
    if (typeof fp !== "string" || seen.has(fp)) continue;
    const c = byFp.get(fp);
    if (!c) continue;
    seen.add(fp);
    selected.push(c);
    if (selected.length >= max) break;
  }

  log("info", "ai_propose_selected", {
    orgId,
    type,
    model: json?.model || getAiModel(),
    candidates: candidates.length,
    selected: selected.length,
  });

  return selected;
}
