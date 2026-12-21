/**
 * Mastra runtime for the Flow spike.
 * Storage is a throwaway Postgres (MASTRA_DATABASE_URL), never the JobsFlow
 * production project. Schema name: mastra.
 */

import { Agent } from "@mastra/core/agent";
import { Mastra } from "@mastra/core";
import { RequestContext } from "@mastra/core/request-context";
import { Memory } from "@mastra/memory";
import { PostgresStore } from "@mastra/pg";
import { getAiModelForFeature, getOpenAiApiKey } from "@/lib/ai/env";
import {
  FLOW_CONTEXT_KEY,
  FLOW_PENDING_QUOTE_KEY,
  FLOW_THREAD_KEY,
  type FlowContext,
  type FlowPendingQuote,
} from "@/lib/flow/context";
import { flowTools } from "@/lib/flow/tools";

const PROFLOW_REF = "lxoucepyyigltrwvslpx";

type FlowGlobals = {
  flowMastraStore?: PostgresStore;
  flowMastra?: Mastra;
  flowAgent?: Agent;
};

const g = globalThis as typeof globalThis & FlowGlobals;

export function mastraDatabaseUrl(): string {
  const url = process.env.MASTRA_DATABASE_URL?.trim() ?? "";
  if (!url) {
    throw new Error("MASTRA_DATABASE_URL is not set");
  }
  if (url.includes(PROFLOW_REF)) {
    throw new Error(
      "MASTRA_DATABASE_URL must not point at the JobsFlow production project",
    );
  }
  return url;
}

function ensureOpenAiEnv(): void {
  const key = getOpenAiApiKey();
  if (key && !process.env.OPENAI_API_KEY) {
    process.env.OPENAI_API_KEY = key;
  }
}

function getStore(): PostgresStore {
  if (!g.flowMastraStore) {
    g.flowMastraStore = new PostgresStore({
      id: "flow-spike-pg",
      connectionString: mastraDatabaseUrl(),
      schemaName: "mastra",
    });
  }
  return g.flowMastraStore;
}

export function flowResourceId(ctx: FlowContext): string {
  return `${ctx.orgId}:${ctx.userId}`;
}

export function getFlowAgent(): Agent {
  ensureOpenAiEnv();
  if (!g.flowAgent) {
    const model = getAiModelForFeature("flow");
    g.flowAgent = new Agent({
      id: "flow",
      name: "flow",
      instructions: [
        "You are Flow, the office assistant for an HVAC and field-service shop.",
        "Be short and practical. Say what you did. Ask when you are unsure.",
        "Use check_stock for part availability.",
        "When the user asks for a quote, or agrees to one, call create_quote.",
        "After create_quote returns queued, reply exactly: On it — I'll message you when it's ready.",
        "Use draft_purchase_order only to prepare a draft PO. It waits for a person to approve.",
        "After draft_purchase_order returns a saved draft, say the PO number and that it is a draft. Do not say it is still waiting for approval.",
        "Never invent prices, stock, or quote numbers. Never send a quote, email, or text.",
        "Never ask for or use another shop's data.",
      ].join(" "),
      model: `openai/${model}`,
      tools: flowTools,
      memory: new Memory({
        storage: getStore(),
        options: { lastMessages: 30, generateTitle: false },
      }),
    });
  }
  return g.flowAgent;
}

export function getFlowMastra(): Mastra {
  if (!g.flowMastra) {
    g.flowMastra = new Mastra({
      agents: { flow: getFlowAgent() },
      storage: getStore(),
    });
  }
  return g.flowMastra;
}

export function buildFlowRequestContext(opts: {
  ctx: FlowContext;
  threadId: string;
}): RequestContext {
  const requestContext = new RequestContext();
  requestContext.set(FLOW_CONTEXT_KEY, opts.ctx);
  requestContext.set(FLOW_THREAD_KEY, opts.threadId);
  return requestContext;
}

export function takePendingQuote(
  requestContext: RequestContext,
): FlowPendingQuote | null {
  const raw = requestContext.get(FLOW_PENDING_QUOTE_KEY);
  requestContext.set(FLOW_PENDING_QUOTE_KEY, null);
  if (!raw || typeof raw !== "object") return null;
  const pending = raw as Partial<FlowPendingQuote>;
  if (!pending.jobId) return null;
  return { jobId: pending.jobId, jobTitle: pending.jobTitle || pending.jobId };
}

export async function appendFlowAssistantMessage(opts: {
  threadId: string;
  resourceId: string;
  text: string;
}): Promise<void> {
  const agent = getFlowAgent();
  const memory = await agent.getMemory();
  if (!memory) throw new Error("Flow memory is not configured");
  await memory.saveMessages({
    messages: [
      {
        id: `flowmsg_${crypto.randomUUID().replace(/-/g, "")}`,
        threadId: opts.threadId,
        resourceId: opts.resourceId,
        role: "assistant",
        createdAt: new Date(),
        content: {
          format: 2,
          parts: [{ type: "text", text: opts.text }],
        },
      },
    ],
  });
}

export function messageText(message: {
  role?: string;
  content?: unknown;
}): string {
  const content = message.content;
  if (typeof content === "string") return content;
  if (!content || typeof content !== "object") return "";
  const parts = (content as { parts?: unknown }).parts;
  if (!Array.isArray(parts)) {
    const text = (content as { content?: unknown }).content;
    return typeof text === "string" ? text : "";
  }
  return parts
    .map((part) => {
      if (!part || typeof part !== "object") return "";
      const row = part as { type?: string; text?: string };
      return row.type === "text" && typeof row.text === "string" ? row.text : "";
    })
    .filter(Boolean)
    .join("\n");
}
