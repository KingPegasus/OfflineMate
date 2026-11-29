import type { ChatMessage } from "@/types/assistant";

/**
 * Small models (Light's 450M most of all) sometimes answer a new question by copying their previous
 * answer from the chat history: found testing 0.14.0 on iOS, "Say hello in French" got the earlier
 * sleep tip word for word. These helpers spot that so the chat can ask again without the history.
 */

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Shortest reply worth checking: "Okay." or "Done." repeating is normal. */
const MIN_REPEAT_CHARS = 40;

function sameText(a: string, b: string): boolean {
  if (a === b) return true;
  const shorter = a.length <= b.length ? a : b;
  const longer = shorter === a ? b : a;
  // A copy that was cut short, or got a few words added at the end.
  return shorter.length >= MIN_REPEAT_CHARS && longer.startsWith(shorter) && shorter.length / longer.length >= 0.8;
}

/**
 * True when `reply` copies an earlier assistant reply in `prompt` (the messages sent to the model)
 * although the user asked something different. Asking the same question again may get the same
 * answer, so that doesn't count.
 */
export function repeatsEarlierReply(reply: string, prompt: ChatMessage[]): boolean {
  const said = normalize(reply);
  if (said.length < MIN_REPEAT_CHARS) return false;
  const lastUser = [...prompt].reverse().find((m) => m.role === "user");
  const asked = normalize(lastUser?.content ?? "");
  for (let i = 0; i < prompt.length; i++) {
    const m = prompt[i];
    if (m.role !== "assistant" || !sameText(said, normalize(m.content))) continue;
    const question = [...prompt.slice(0, i)].reverse().find((p) => p.role === "user");
    if (question && normalize(question.content) === asked) continue;
    return true;
  }
  return false;
}

/** The prompt without earlier turns: the system message(s) and the user's latest message. */
export function withoutHistory(prompt: ChatMessage[]): ChatMessage[] {
  const lastUserIndex = prompt.map((m) => m.role).lastIndexOf("user");
  return prompt.filter((m, i) => m.role === "system" || i === lastUserIndex);
}
