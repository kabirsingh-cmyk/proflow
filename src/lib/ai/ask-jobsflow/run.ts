/**
 * Ask JobsFlow orchestrator — multi-turn tool loop via runAi, org-scoped tools.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  executeCreateProposal,
  executeSuggestNavigate,
} from "@/lib/ai/ask-jobsflow/create-proposal";
import { executeReadTool } from "@/lib/ai/ask-jobsflow/read-tools";
import { ASK_JOBSFLOW_TOOLS } from "@/lib/ai/ask-jobsflow/tools";
import {
  ASK_JOBSFLOW_FEATURE,
  ASK_JOBSFLOW_PROMPT_VERSION,
  ASK_MAX_TOOL_ROUNDS,
  type AskChatMessage,
  type AskJobsFlowResult,
  type AskProposalCreated,
  type AskToolTrace,
} from "@/lib/ai/ask-jobsflow/types";
import type { OpenAiMessage } from "@/lib/ai/openai";
import {
  OPENAI_SPEND_CAP_REASON,
  openAiSpendBlockError,
} from "@/lib/ai/openai-spend-cap";
import { runAi } from "@/lib/ai/run";
import { todayIsoDate } from "@/lib/invoices";
import { capAskMessages } from "@/lib/ai/ask-limits";

function buildSystemPrompt(timeZone: string): string {
  const today = todayIsoDate(timeZone);
  return [
    "You are Ask JobsFlow — the in-app office assistant for one service business on Jobsflow.",
    `Today's date in the organization timezone (${timeZone}) is ${today}.`,
    "Use that as “today” for relative windows (this week, last 30 days, overdue, MTD). Never invent another current date.",
    "Answer using ONLY the provided tools. Never invent invoice balances, job counts, or customer data.",
    "Every read tool is org-scoped and row-capped. Prefer calling a tool over guessing.",
    "For AR/collections, prefer distinct customerCount over invoice counts when the user asks how many customers owe money.",
    "For any per-customer money question (who owes more than $X, who owes the most, a customer’s total open balance), call customer_open_balances. Never sum balances from a truncated invoices_search or ar_aging list — those lists are incomplete.",
    "When the user wants an action (remind, chase AR, draft follow-up, unlock parts, etc.), call create_proposal.",
    "create_proposal only files a pending Exception-desk card — office must Confirm. Never claim you sent email, moved money, or changed stock.",
    "If create_proposal fails with no_eligible_candidate, explain honestly that rules do not currently allow that propose (e.g. invoice not overdue).",
    "Use suggest_navigate for deep links. Cite tool results with names/numbers and paths when useful.",
    "Be concise. If the shop has little data, say so plainly.",
    "Do not write SQL. Do not ask for API keys. Do not discuss other organizations.",
  ].join(" ");
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || "{}") as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

const ASK_MONTHLY_LIMIT_LINE = "This shop's monthly AI limit was reached.";

function toolSummaryFallback(toolsUsed: AskToolTrace[]): string {
  const tools =
    toolsUsed.map((t) => `${t.name}: ${t.summary}`).join("\n") ||
    "I ran tools but could not form a final answer.";
  return `${tools}\n${ASK_MONTHLY_LIMIT_LINE}`;
}

function contentText(message: OpenAiMessage): string {
  if (typeof message.content === "string") return message.content.trim();
  if (Array.isArray(message.content)) {
    return message.content
      .map((part) =>
        part && typeof part === "object" && "text" in part
          ? String((part as { text?: string }).text ?? "")
          : "",
      )
      .join("")
      .trim();
  }
  return "";
}

export async function runAskJobsFlow(opts: {
  sb: SupabaseClient;
  organizationId: string;
  userId: string;
  messages: AskChatMessage[];
  canPropose: boolean;
  timeZone?: string;
}): Promise<AskJobsFlowResult> {
  const started = Date.now();
  const aiRunIds: string[] = [];
  const toolsUsed: AskToolTrace[] = [];
  const proposals: AskProposalCreated[] = [];
  const navigations: string[] = [];
  const timeZone = opts.timeZone?.trim() || "America/Los_Angeles";

  const history = capAskMessages(opts.messages).map(
    (m): OpenAiMessage => ({
      role: m.role,
      content: m.content,
    }),
  );

  if (!history.length || history[history.length - 1]?.role !== "user") {
    return {
      ok: false,
      reason: "empty_message",
      error: "Send a user question",
      aiRunIds,
      latencyMs: Date.now() - started,
    };
  }

  const thread: OpenAiMessage[] = [
    { role: "system", content: buildSystemPrompt(timeZone) },
    ...history,
  ];

  let finalAnswer = "";
  let model = "";

  for (let round = 0; round < ASK_MAX_TOOL_ROUNDS; round += 1) {
    const chat = await runAi({
      feature: ASK_JOBSFLOW_FEATURE,
      promptVersion: ASK_JOBSFLOW_PROMPT_VERSION,
      organizationId: opts.organizationId,
      createdBy: opts.userId,
      entityType: "ask_jobsflow",
      entityId: opts.organizationId,
      messages: thread,
      tools: ASK_JOBSFLOW_TOOLS,
      toolChoice: "auto",
      requireJson: false,
      temperature: 0.2,
    });

    if (chat.aiRunId) aiRunIds.push(chat.aiRunId);

    if (!chat.ok) {
      if (chat.reason === "openai_key_missing") {
        return {
          ok: false,
          reason: "openai_key_missing",
          error: "OPENAI_API_KEY is not configured",
          aiRunIds,
          latencyMs: Date.now() - started,
        };
      }
      if (chat.reason === OPENAI_SPEND_CAP_REASON && toolsUsed.length > 0) {
        finalAnswer = toolSummaryFallback(toolsUsed);
        break;
      }
      return {
        ok: false,
        reason: chat.reason,
        error: chat.error || openAiSpendBlockError(chat.reason) || chat.reason,
        aiRunIds,
        latencyMs: Date.now() - started,
      };
    }

    model = chat.model;
    const toolCalls = chat.message.tool_calls ?? [];
    thread.push({
      role: "assistant",
      content: chat.message.content,
      tool_calls: toolCalls.length ? toolCalls : undefined,
    });

    if (!toolCalls.length) {
      finalAnswer = contentText(chat.message);
      break;
    }

    for (const call of toolCalls) {
      const name = call.function?.name ?? "";
      const args = parseArgs(call.function?.arguments ?? "{}");
      let toolPayload: Record<string, unknown> = {};
      let summary = "";
      let ok = false;
      let href: string | null | undefined;

      if (name === "create_proposal") {
        const result = await executeCreateProposal({
          sb: opts.sb,
          orgId: opts.organizationId,
          type: typeof args.type === "string" ? args.type : "",
          entityId: typeof args.entityId === "string" ? args.entityId : "",
          reason: typeof args.reason === "string" ? args.reason : "",
          confidence:
            typeof args.confidence === "number" ? args.confidence : undefined,
          aiRunId: chat.aiRunId,
          timeZone,
          canPropose: opts.canPropose,
        });
        ok = result.ok;
        summary = result.summary;
        toolPayload = result.data;
        href = result.href;
        if (result.proposal) proposals.push(result.proposal);
      } else if (name === "suggest_navigate") {
        const result = executeSuggestNavigate(args);
        ok = result.ok;
        summary = result.summary;
        toolPayload = result.data;
        href = result.href;
        if (result.path) navigations.push(result.path);
      } else {
        const result = await executeReadTool(
          name,
          args,
          opts.sb,
          opts.organizationId,
          timeZone,
        );
        ok = result.ok;
        summary = result.summary;
        toolPayload = result.data;
        href = result.href;
      }

      toolsUsed.push({
        name: name || "unknown",
        ok,
        summary,
        href: href ?? null,
      });

      thread.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify({
          ok,
          summary,
          ...toolPayload,
        }),
      });
    }
  }

  if (!finalAnswer) {
    // Last round still wanted tools — one more no-tools synthesis turn.
    const wrap = await runAi({
      feature: ASK_JOBSFLOW_FEATURE,
      promptVersion: ASK_JOBSFLOW_PROMPT_VERSION,
      organizationId: opts.organizationId,
      createdBy: opts.userId,
      entityType: "ask_jobsflow",
      entityId: opts.organizationId,
      messages: [
        ...thread,
        {
          role: "user",
          content:
            "Using the tool results above, answer the original question briefly. Mention any proposals created and that Confirm is required on the Exception desk.",
        },
      ],
      toolChoice: "none",
      requireJson: false,
      temperature: 0.2,
    });
    if (wrap.aiRunId) aiRunIds.push(wrap.aiRunId);
    if (wrap.ok) {
      model = wrap.model;
      finalAnswer = contentText(wrap.message);
    } else if (wrap.reason === OPENAI_SPEND_CAP_REASON && toolsUsed.length > 0) {
      finalAnswer = toolSummaryFallback(toolsUsed);
    } else if (wrap.reason === OPENAI_SPEND_CAP_REASON) {
      return {
        ok: false,
        reason: wrap.reason,
        error: wrap.error || openAiSpendBlockError(wrap.reason) || wrap.reason,
        aiRunIds,
        latencyMs: Date.now() - started,
      };
    } else {
      finalAnswer =
        toolsUsed.map((t) => `${t.name}: ${t.summary}`).join("\n") ||
        "I ran tools but could not form a final answer.";
    }
  }

  return {
    ok: true,
    answer: finalAnswer || "No answer.",
    model,
    toolsUsed,
    proposals,
    navigations,
    aiRunIds,
    latencyMs: Date.now() - started,
  };
}
