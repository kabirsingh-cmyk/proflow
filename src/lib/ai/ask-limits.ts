import type { AskChatMessage } from "@/lib/ai/ask-jobsflow/types";

/** Ask keeps a short recent window. Extra history is dropped, not sent on. */
export const ASK_MAX_MESSAGES = 24;
export const ASK_MAX_MESSAGE_CHARS = 8000;

export function capAskMessages(messages: AskChatMessage[]): AskChatMessage[] {
  const cleaned: AskChatMessage[] = [];
  for (const message of messages) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    const content = message.content.trim().slice(0, ASK_MAX_MESSAGE_CHARS);
    if (!content) continue;
    cleaned.push({ role: message.role, content });
  }
  return cleaned.slice(-ASK_MAX_MESSAGES);
}
