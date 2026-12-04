import { normalizeIntentInput, routeIntent } from "@/ai/intent-router";
import { buildKeywordNotesReply, noteSearchTerms, searchNotesByKeywords } from "@/context/keyword-notes";
import { hasEveryTerm, recallFromMemories } from "@/context/remember";
import type { ChatMessage } from "@/types/assistant";

/**
 * Answers questions about the user's own details without the model. LFM 2.5 VL 1.6B (the default on
 * Balanced, and on Smartest before 0.15.0) refused to repeat what it had just been told. In tests on 0.15.0, "What is my
 * name…?" was right in 1 of 60 replies across five prompts. Changing the message's layout also failed:
 * the best wording got 12 of 24 new questions right, and others made up an age. Quoting the user can't
 * make anything up.
 */

/** "What is my…", "Where did I park…", "Do you remember my name?". Not advice: "What should I…", "How can I…". */
const LOOKUP =
  /^(?:(?:hey|hi|hello|ok|okay|please|so|and)[\s,.!]+|(?:can|could|would) you (?:please )?tell me\s+|tell me\s+)*(?:what(?:'s| is| are| was| were| am| do| did| colou?r| kind| type| day| date| time| month)|where(?:'s| is| are| was| were| do| does| did| am)|when(?:'s| is| are| was| were| do| did| does)|who(?:'s| is| are| was)|which|how many|how old|how much|do you (?:know|remember))\b/;
const ABOUT_USER = /\b(?:my|mine|i|our|ours)\b/;
/** Asks for an opinion, advice, an explanation or a calculation, not for a fact the user gave. */
const ASKS_ADVICE = /\b(?:if|should|could|can|would|best|better|need to|chances?|risks?|options?|ideas?|mean|means|think|feel|wrong|improve|fix)\b/;

export function isPersonalLookup(question: string): boolean {
  const text = normalizeIntentInput(question).trim();
  return LOOKUP.test(text) && ABOUT_USER.test(text) && !ASKS_ADVICE.test(text);
}

/** Words that say what kind of answer is wanted, so the user's own words often don't have them. */
const ANSWER_WORDS = new Set([
  "name", "called", "many", "much", "month", "date", "day", "time", "colour", "color", "kind", "type", "old",
]);
/** Too general to find something by themselves: "my favourite food" doesn't answer "my favourite colour". */
const GENERAL_WORDS = new Set(["favourite", "favorite", "best", "new", "first", "last", "like", "likes", "want", "got"]);

/** Each part of "What is my name and how many cats do I have?", with the words to look for. */
function questionParts(question: string): { text: string; terms: string[] }[] {
  return normalizeIntentInput(question)
    .split(/\band\b|[?;]/)
    .map((text) => ({ text, terms: noteSearchTerms(text).filter((t) => t !== "many" && t !== "much" && t !== "tell") }))
    .filter((part) => part.terms.length > 0);
}

/** About the user, or someone or something they mentioned ("…and what does he like?"). */
const ABOUT_THEIR_LIFE = /\b(?:my|mine|i|our|ours|he|she|they|him|her|them|it)\b/;

/**
 * Whose detail it is. With one word to find, the text must say "my" too: "My sister's birthday" and "the
 * name of that film" don't answer "my birthday" and "my name". Two words are more specific, so "wifi
 * password is…" answers "my wifi password", unless it's someone else's ("Ali's wifi password").
 */
function hasSameOwner(question: string, text: string): boolean {
  const asked = normalizeIntentInput(question);
  const plain = normalizeIntentInput(text);
  const specific = noteSearchTerms(asked).length >= 2;
  return [...asked.matchAll(/\b(?:my|our)\s+([a-z]+)('s)?/g)].every(([, word, possessive]) => {
    if (possessive) return new RegExp(`\\b(?:my|our)\\s+${word}\\b`).test(plain);
    const detail = `${word!.replace(/s$/, "")}(?:s|es)?\\b(?!')`;
    if (new RegExp(`\\b(?:my|our)\\s+${detail}`).test(plain)) return true;
    const someoneElses = new RegExp(`(?:'s|\\b(?:his|her|their|your))\\s+${detail}`).test(plain);
    return specific && !someoneElses && new RegExp(`\\b${detail}`).test(plain);
  });
}

const IS_QUESTION = /\?\s*$|^\s*(?:what|where|when|which|who|whose|why|how|is|are|am|do|does|did|can|could|would|should|will)\b/i;

/** Says the user doesn't know something or wants to find out, so it can't be the answer. */
const NOT_AN_ANSWER =
  /\b(?:forgot|forgotten|unknown|unsure|not sure|wonder(?:ing)?|(?:want|need|like|trying) to (?:know|find|learn|understand)|(?:don't|do not|didn't|can't|cannot) (?:know|remember|recall|understand))\b/;

/** Something the user said about themselves, rather than a question, a request for a tool or a photo. */
function isStatement(message: ChatMessage): boolean {
  const text = normalizeIntentInput(message.content);
  return (
    message.role === "user" &&
    !message.imageUri &&
    !IS_QUESTION.test(text) &&
    !NOT_AN_ANSWER.test(text) &&
    /\b(?:my|mine|i|i'm|i've|we|our)\b/.test(text) &&
    routeIntent(message.content) === "direct"
  );
}

const MAX_QUOTE_CHARS = 300;

function quote(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > MAX_QUOTE_CHARS ? `${oneLine.slice(0, MAX_QUOTE_CHARS).trimEnd()}…` : oneLine;
}

/**
 * Quotes what the user said earlier in this chat: `Earlier you said: "Hi, my name is Sam…"`. The newest
 * match is used, so a correction replaces what came before it. Null when nothing matches.
 */
export function recallFromChat(question: string, earlier: readonly ChatMessage[]): string | null {
  if (!isPersonalLookup(question)) return null;
  const statements = earlier.filter(isStatement).map((m) => m.content).reverse();
  const parts = questionParts(question);
  // "What is the capital of Peru and what is my name?": the model has to answer the first part.
  if (parts.some((part) => !ABOUT_THEIR_LIFE.test(part.text))) return null;
  const found = new Set<string>();
  for (const { text, terms } of parts) {
    const candidates = statements.filter((s) => hasSameOwner(text, s));
    const exact = candidates.find((s) => hasEveryTerm(s, terms));
    // "What is my son's name?" is answered by "my son Adam…", which doesn't have "name".
    const subject = terms.filter((t) => !ANSWER_WORDS.has(t));
    const canUseSubject = subject.length > 0 && subject.some((t) => !GENERAL_WORDS.has(t));
    const match = exact ?? (canUseSubject ? candidates.find((s) => hasEveryTerm(s, subject)) : undefined);
    if (match) found.add(quote(match));
  }
  if (found.size === 0) return null;
  const quotes = [...found];
  return quotes.length === 1
    ? `Earlier you said: "${quotes[0]}"`
    : `Earlier you said:\n${quotes.map((q) => `- "${q}"`).join("\n")}`;
}

/**
 * Notes with every word of the question, at least two: "What is my wifi password?" used to go to the
 * model, and on Light it made one up. One word ("What is my name?") could match an unrelated note.
 */
export function recallFromNotes(question: string): string | null {
  if (!isPersonalLookup(question)) return null;
  const terms = noteSearchTerms(question);
  if (terms.length < 2) return null;
  const notes = searchNotesByKeywords(question, 50)
    .notes.filter((n) => hasEveryTerm(`${n.title}\n${n.content}`, terms))
    .slice(0, 5);
  return notes.length > 0 ? buildKeywordNotesReply(terms, notes) : null;
}

/** The user's own details from this chat, saved memories or notes, or null to ask the model. */
export function answerPersonalLookup(input: {
  question: string;
  /** This chat's messages before the question. */
  earlier: readonly ChatMessage[];
  memories: readonly string[];
  /** The model can't use what it's told (`ModelSpec.forgetsDetails`). */
  modelForgets: boolean;
  /** Light answers from memories itself, for any kind of question. */
  isLite: boolean;
}): string | null {
  const { question, earlier, memories, modelForgets, isLite } = input;
  if (isLite || (modelForgets && isPersonalLookup(question))) {
    const recalled = recallFromMemories(question, memories.filter((m) => hasSameOwner(question, m)));
    if (recalled) return recalled;
  }
  if (modelForgets) {
    const said = recallFromChat(question, earlier);
    if (said) return said;
  }
  return isLite || modelForgets ? recallFromNotes(question) : null;
}

/**
 * The memories that share a word with the question. With even one unrelated memory in its prompt, LFM 2.5
 * VL 1.6B refused "What is the capital of Peru?" 4 of 4 times ("I don't have access to a tool"). Without
 * it, it was right 4 of 4 times.
 */
export function memoriesForQuestion<T extends { content: string }>(question: string, memories: readonly T[]): T[] {
  const terms = noteSearchTerms(question);
  return memories.filter((m) => terms.some((t) => hasEveryTerm(m.content, [t])));
}
