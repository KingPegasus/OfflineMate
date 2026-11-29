/**
 * Words around a name in a contact question ("What is Ali's phone number?", "find contact Sara Khan",
 * "call mom"). The system contact search matches the name field, so the whole sentence found no one.
 */
const FILLER_WORDS = new Set([
  "hey", "ok", "okay", "please", "pls", "can", "could", "would", "will", "you", "me", "i", "do", "have", "got",
  "find", "search", "look", "up", "lookup", "show", "get", "give", "tell", "send", "share", "need", "want",
  "what", "whats", "what's", "which", "is", "are", "was", "the", "a", "an", "my", "for", "of", "to", "from",
  "in", "on", "with", "at", "and", "contact", "contacts", "details", "detail", "info", "information",
  "phone", "mobile", "cell", "cellphone", "telephone", "number", "numbers", "no", "num", "call", "text",
  "dial", "ring", "saved", "list",
]);

/** The name to search for, or "" if the text is only filler ("show my contacts"). */
export function extractContactName(text: string): string {
  const words = text
    .normalize("NFKC")
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[?!.,;:"()]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    // "Ali's" → "Ali"
    .map((w) => w.replace(/'s$/i, "").replace(/'$/, ""));
  return words
    .filter((w) => !FILLER_WORDS.has(w.toLowerCase()))
    .slice(0, 4)
    .join(" ");
}

export interface ContactSearch {
  name: string;
  /**
   * Accept only contacts with these as whole words. The system search also matches part of a name,
   * so "Jame" (from "James number") would find Jamela and show the wrong person's number.
   */
  wholeWords: boolean;
}

/** "Sarah Khans" → "Sarah Khan"; null when the last word can't be a name typed without its apostrophe. */
function withoutPossessiveS(name: string): string | null {
  return /[^\s]{2,}[^sS\s][sS]$/.test(name) ? name.slice(0, -1) : null;
}

/**
 * Searches to try in order. A final "s" may be part of the name ("James") or a possessive typed
 * without its apostrophe ("Sarahs"), so both are tried as whole words first. Part of a name comes
 * last: "Alis" is part of "Alisha", who must not be found before Ali.
 */
export function contactSearches(name: string): ContactSearch[] {
  return contactSearchNames(name).flatMap((typed) => {
    const bare = withoutPossessiveS(typed);
    const anyPart = { name: typed, wholeWords: false };
    return bare ? [{ name: typed, wholeWords: true }, { name: bare, wholeWords: true }, anyPart] : [anyPart];
  });
}

/** True when every word of `name` is a whole word of the contact's name ("sarah" in "Sarah Khan"). */
export function hasWholeWords(contactName: string | undefined, name: string): boolean {
  const split = (text: string) => text.normalize("NFKC").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const words = split(contactName ?? "");
  const wanted = split(name);
  return wanted.length > 0 && wanted.every((word) => words.includes(word));
}

/** Names to try in order: the full name, then each word ("Ali Khan" saved as "Ali K." still matches "Ali"). */
export function contactSearchNames(name: string): string[] {
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return words;
  return [name, ...words.filter((w) => w.length > 1)];
}
