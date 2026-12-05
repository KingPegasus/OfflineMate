import type { ChatMessage } from "@/types/assistant";

const OFFLINE = "Your phone is offline, so I couldn't reach ";
const ONLINE = "Your phone seems to be online, but I couldn't reach ";

/** What to tell the user when a request couldn't reach `service` ("the weather service"). */
export function connectionMessage(offline: boolean, service: string): string {
  return offline
    ? `${OFFLINE}${service}. Connect to the internet and try again.`
    : `${ONLINE}${service}. Please try again. If it keeps happening, try another network, or turn off any VPN or ad blocker.`;
}

export function isConnectionMessage(text: string): boolean {
  return text.startsWith(OFFLINE) || text.startsWith(ONLINE);
}

/**
 * The chat without requests that failed because of the connection, for the model. After one, LFM 2.5 VL
 * 1.6B answered "What is the capital of Egypt?" with "Your phone is offline, so I couldn't find web
 * search." The user's latest message is always kept.
 */
export function withoutConnectionProblems(messages: ChatMessage[]): ChatMessage[] {
  const failed = new Set<number>();
  messages.forEach((m, i) => {
    if (m.role !== "assistant" || !isConnectionMessage(m.content)) return;
    failed.add(i);
    if (messages[i - 1]?.role === "user") failed.add(i - 1);
  });
  return failed.size === 0 ? messages : messages.filter((_, i) => !failed.has(i));
}
