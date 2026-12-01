import { buildKeywordNotesReply, searchNotesByKeywords } from "@/context/keyword-notes";
import { noteQuestionStandsAlone } from "@/ai/repeat-guard";
import { hasEveryTerm, recallFromMemories } from "@/context/remember";

/**
 * Asks what a saved note says: "What did I save about rent?", "Summarize my notes about Paris". Not
 * "How many saved notes do I have?" or "How do I delete my notes?".
 */
const ASKS_WHAT_WAS_SAVED =
  /\b(?:did|have|had)\s+i\s+(?:ever\s+)?(?:save|saved|note|noted)\b|\bnotes?\s+(?:say\s+)?(?:about|on|for|mention(?:ing)?)\b/i;

/** True when the app can answer by itself if the search by meaning finds nothing. */
export function canReplyWhenNothingFound(question: string): boolean {
  return noteQuestionStandsAlone(question) && ASKS_WHAT_WAS_SAVED.test(question);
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
  const recalled = recallFromMemories(question, memories);
  if (recalled) return { text: recalled, found: true };
  const search = searchNotesByKeywords(question, 50);
  const terms = search.terms;
  // The search by meaning found nothing, so one word, or part of one, isn't enough to call it a match.
  const notes = search.notes.filter((n) => hasEveryTerm(`${n.title}\n${n.content}`, terms)).slice(0, 5);
  const text = buildKeywordNotesReply(terms, notes);
  return text ? { text, found: notes.length > 0 } : null;
}
