import { buildKeywordNotesReply, noteSearchTerms, searchNotesByKeywords } from "@/context/keyword-notes";
import { noteQuestionStandsAlone, refersBack, savedNoteFollowUp } from "@/ai/repeat-guard";
import { hasEveryTerm, recallFromMemories } from "@/context/remember";

/**
 * Asks what a saved note says: "What did I save about rent?", "Summarize my notes about Paris". Not
 * "How many saved notes do I have?" or "How do I delete my notes?".
 */
const ASKS_WHAT_WAS_SAVED =
  /\b(?:did|have|had)\s+i\s+(?:ever\s+)?(?:save|saved|note|noted)\b|\bnotes?\s+(?:say\s+)?(?:about|on|for|mention(?:ing)?)\b/i;

/** Asks when something was saved. A search for "week" or "today" can't answer that. */
const ASKS_WHEN =
  /\b(?:today|tonight|yesterday|recently|lately|when|(?:this|last|past|next) (?:morning|afternoon|evening|week|month|year))\b/i;

/**
 * Asks about what the user saved or said: "What did I save about rent?", "Summarize my notes", "my meeting notes".
 * "Is it rude to cancel a meeting?" and "What is the history of Rome?" route to notes too (they have "meeting" and
 * "history"), but they aren't about anything saved: on Light, "I couldn't find a saved note that mentions rude…"
 * was the whole reply (emulator, 0.15.0 testing; 0.14.0 too).
 */
export function asksAboutSaved(question: string): boolean {
  return (
    ASKS_WHAT_WAS_SAVED.test(question) ||
    /\b(?:my|saved|our|chat)\s+(?:\w+\s+)?(?:notes?|memor(?:y|ies)|history)\b|\bwhat did i\b|\bsummari[sz]e\b|\bremember\b/i.test(question)
  );
}

/** True when the app can answer by itself if the search by meaning finds nothing. */
export function canReplyWhenNothingFound(question: string): boolean {
  if (ASKS_WHEN.test(question)) return false;
  return (noteQuestionStandsAlone(question) || savedNoteFollowUp(question)) && ASKS_WHAT_WAS_SAVED.test(question);
}

/**
 * The reply to "What else did I save about it?", or null for other questions. Neither search can tell what
 * "it" is: Balanced made up a note, and Light's search looked for "else".
 */
export function unclearFollowUpReply(question: string): string | null {
  return savedNoteFollowUp(question) && noteSearchTerms(question).every(refersBack)
    ? "I couldn't find another saved note about that. Try asking with a word from the note."
    : null;
}

/**
 * Balanced and Smartest's reply to a question about saved notes when the search by meaning found nothing:
 * a saved memory, then notes with all the same words, then "I couldn't find a saved note…". The model isn't
 * used. With nothing to go on, Balanced repeated its instructions ("I did not find matching notes—not a
 * generic unrelated answer"): 2 of 4 times on 0.14.0, and 4 of 4 while testing 0.15.0, which asks these
 * questions without the chat history. Null when the question has no keywords, such as "Summarize my notes".
 */
export function replyWhenNothingFound(
  question: string,
  memories: readonly string[],
): { text: string; found: boolean } | null {
  const unclear = unclearFollowUpReply(question);
  if (unclear) return { text: unclear, found: false };
  const recalled = recallFromMemories(question, memories);
  if (recalled) return { text: recalled, found: true };
  const search = searchNotesByKeywords(question, 50);
  // "What else did I save about rent?" is about rent, not "else".
  const terms = search.terms.filter((t) => !refersBack(t));
  // The search by meaning found nothing, so one word, or part of one, isn't enough to call it a match.
  const notes = search.notes.filter((n) => hasEveryTerm(`${n.title}\n${n.content}`, terms)).slice(0, 5);
  const text = buildKeywordNotesReply(terms, notes);
  return text ? { text, found: notes.length > 0 } : null;
}
