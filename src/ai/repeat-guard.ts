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
    const earlier = normalize(m.content);
    // Or the whole earlier answer, then more: Light began a photo answer with its previous "This QR code says: …"
    // reply, then answered (testing 0.15.0); that was too much added text for `sameText`.
    const startsWithIt = earlier.length >= MIN_REPEAT_CHARS && said.length > earlier.length && said.startsWith(earlier);
    if (m.role !== "assistant" || !(sameText(said, earlier) || startsWithIt)) continue;
    const question = [...prompt.slice(0, i)].reverse().find((p) => p.role === "user");
    if (question && normalize(question.content) === asked) continue;
    return true;
  }
  return false;
}

/**
 * Asks about saved notes. The note search also handles questions about the chat, such as "Summarize the
 * story" or "What did I ask?" (`CONTEXT_KEYWORDS`), and those need the history.
 */
const ASKS_ABOUT_SAVED_NOTES =
  /\b(?:did|have|had)\s+i\s+(?:ever\s+)?(?:save|saved|note|noted)\b|\bmy\s+(?:saved\s+)?notes?\b|\bsaved\s+notes?\b/i;

/** Refers to something earlier in the chat: "What else did I save about it?", "And what did I save about bread?" */
const REFERS_BACK =
  /^\s*(?:and|but|or|so|then|what about|how about)\b|\b(?:it|its|that|those|these|this|them|they|he|him|his|she|her|hers|one|ones|else|again|another|other|others|more|also|too|same|instead|previous|previously|earlier|before|last|first|second|third|chat|chats|conversation|discussed|talked|told|reply|replies|answer|answers|we|our|above)\b/i;

/** The question needs something from earlier in the chat, such as what "it" is. */
export function refersBack(question: string): boolean {
  return REFERS_BACK.test(question);
}

/** Asks about the chat itself, not about saved notes. */
const ABOUT_THE_CHAT = /\b(?:chats?|conversation|discussed|talked|told|reply|replies|answers?|above)\b/i;

/** Only words that stand for something else: not "first", "last" or the "this" in "this week". */
const STANDS_FOR_SOMETHING =
  /\b(?:it|them|those|these|else|another)\b|\b(?:about|on|for) (?:that|this)\b(?!\s+[a-z])/i;

/** "What else did I save about it?": about saved notes, but it needs the chat to know what "it" is. */
export function savedNoteFollowUp(question: string): boolean {
  return (
    ASKS_ABOUT_SAVED_NOTES.test(question) && STANDS_FOR_SOMETHING.test(question) && !ABOUT_THE_CHAT.test(question)
  );
}

/**
 * For asking again after a copied reply, when the question refers back ("What should I bring to it?").
 * Without the history, the model can't know what "it" is. With the user's previous message beside the
 * question, LFM 2.5 VL 1.6B gave a useful answer 3 of 4 times. With the normal prompt, it was 0 of 4.
 */
export function withPreviousQuestion(prompt: ChatMessage[]): ChatMessage[] {
  const users = prompt.flatMap((m, i) => (m.role === "user" ? [i] : []));
  const lastIndex = users[users.length - 1];
  const previousIndex = users[users.length - 2];
  if (lastIndex === undefined || previousIndex === undefined) return withoutHistory(prompt);
  return prompt.map((m, i) =>
    i === lastIndex
      ? { ...m, content: `Earlier I told you:\n- "${prompt[previousIndex]!.content}"\n\nUse that to answer: ${m.content}` }
      : m,
  );
}

/**
 * True for a question about saved notes that makes sense on its own, such as "What did I save about the
 * dentist?". It's asked without the chat history. The note search doesn't use the history, and with it,
 * Balanced copied the pattern of earlier replies: after "1 event tomorrow: …" and "Note saved: …", note
 * answers began "1 event saved: …" (0.14.0) or "1 note saved: …" (testing 0.15.0). Checking the answers
 * for copied words missed some of these. When in doubt, the history is kept.
 */
export function noteQuestionStandsAlone(question: string): boolean {
  return ASKS_ABOUT_SAVED_NOTES.test(question) && !REFERS_BACK.test(question);
}

/** The prompt without earlier turns: the system message(s) and the user's latest message. */
export function withoutHistory(prompt: ChatMessage[]): ChatMessage[] {
  const lastUserIndex = prompt.map((m) => m.role).lastIndexOf("user");
  return prompt.filter((m, i) => m.role === "system" || i === lastUserIndex);
}

/**
 * Words in a photo question that point at earlier messages. Not "this" or "it": those mean the new photo.
 * "Is this the same as the earlier one?", "Compare it with the last photo", "And this one?"
 */
const PHOTO_REFERS_BACK =
  /^\s*(?:and|but|or|so|then|what about|how about)\b|\b(?:previous|previously|earlier|before|last|other|others|first|second|both|compare|compared|same|again|instead|also|too|chat|conversation|told|said|reply|replies|answer|answers|above)\b/i;

/** How many of the user's earlier messages a photo question keeps. */
const PHOTO_CONTEXT_MESSAGES = 3;

/**
 * A question sent with a new photo is asked without the earlier replies, unless it refers back. With them, Light
 * (LFM 2.5 VL 450M) began its answer about a photo with no code by copying the app's reply about the QR code in
 * the photo before ("This QR code says: …"; testing 0.15.0). What the user said earlier still matters ("I'm
 * vegetarian", then a menu photo), so their last few messages without a photo go with the question. The new photo
 * and what its codes say are kept: the photo is on the latest message and the codes are in the system prompt.
 */
export function photoQuestionPrompt(question: string, prompt: ChatMessage[]): ChatMessage[] {
  if (PHOTO_REFERS_BACK.test(question)) return prompt;
  const lastUserIndex = prompt.map((m) => m.role).lastIndexOf("user");
  const said = prompt
    .filter((m, i) => m.role === "user" && i !== lastUserIndex && !m.imageUri && m.content.trim())
    .slice(-PHOTO_CONTEXT_MESSAGES)
    .map((m) => `- "${m.content.trim()}"`);
  const asked = withoutHistory(prompt);
  if (said.length === 0) return asked;
  return asked.map((m) =>
    m.role === "user" ? { ...m, content: `Earlier I told you:\n${said.join("\n")}\n\nAbout this photo: ${m.content}` } : m,
  );
}
