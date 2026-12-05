import { noteSearchTerms } from "@/context/keyword-notes";

/**
 * "Remember …" messages are saved as memories the assistant sees in later chats (Settings → Clear
 * chats and memories deletes them). These turn the message into the memory and its confirmation.
 */

/** "Remember that my locker code is 42" → "my locker code is 42"; null when it isn't one. */
export function rememberedText(message: string): string | null {
  const m = /^remember\s+(?:that\s+)?(.+)$/is.exec(message.trim());
  const text = m?.[1]?.trim().replace(/[.!]+$/, "");
  return text ? text : null;
}

/** "Got it. I'll remember that your locker code is 42." */
export function rememberConfirmation(memory: string): string {
  const yours = memory
    .replace(/\bI am\b/gi, "you are")
    .replace(/\bI'm\b/gi, "you're")
    .replace(/\bmy\b/gi, "your")
    .replace(/\bmine\b/gi, "yours")
    .replace(/\bme\b/gi, "you")
    .replace(/\bI\b/g, "you");
  return `Got it. I'll remember that ${yours}.`;
}

/** True when `text` has every term as a whole word, so "car" never finds "card" but "park" finds "parked". */
export function hasEveryTerm(text: string, terms: readonly string[]): boolean {
  const words = text.toLowerCase().split(/[^a-z0-9]+/);
  return terms.every((t) => ["", "s", "es", "ed", "ing"].some((end) => words.includes(t + end)));
}

const QUESTION = /\?\s*$|^\s*(?:what|what's|whats|where|when|which|who|how|do you (?:know|remember)|did i)\b/i;

/** Only questions about the user: "What is wifi?" must not get the saved wifi password. */
const ABOUT_USER = /\b(?:my|mine|i|our|ours|we)\b/i;

/**
 * Answers a question from saved memories when every keyword of the question is in one: "What's my
 * locker code?" → "You asked me to remember that your locker code is 42." Light's small model ignored
 * the memories in its prompt ("I don't have a locker code", 0.14.0 testing), so Light answers these
 * itself. Null when the message isn't a question or no memory has all its keywords.
 */
export function recallFromMemories(question: string, memories: readonly string[]): string | null {
  if (!QUESTION.test(question) || !ABOUT_USER.test(question)) return null;
  const terms = noteSearchTerms(question);
  if (terms.length === 0) return null;
  // The same thing can be saved more than once; say it once.
  const hits = [...new Map(memories.map((m) => [m.trim().toLowerCase(), m])).values()].filter((m) =>
    hasEveryTerm(m, terms),
  );
  if (hits.length === 0) return null;
  const yours = hits.slice(0, 3).map((m) => rememberConfirmation(m).replace(/^Got it\. I'll remember that /, "").replace(/\.$/, ""));
  return yours.length === 1
    ? `You asked me to remember that ${yours[0]}.`
    : `You asked me to remember:\n${yours.map((y) => `- ${y}`).join("\n")}`;
}
