import { placeInTimeQuestion } from "@/utils/place-time";

export type IntentType = "direct" | "context" | "tool" | "datetime";

/**
 * Lowercased text with curly apostrophes made straight. iPhone keyboards type "today’s" (U+2019), and
 * every phrase check that has a "'" must see the same text the router saw, or it misses the phrase.
 */
export function normalizeIntentInput(input: string): string {
  return input
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .toLowerCase();
}

/**
 * Coarse keyword routing before LLM/tool execution.
 * Prefer multi-word / explicit phrases over single words to limit false positives
 * (e.g. code "call", prose "event", definitional "what is an LLM?").
 * @see docs/intent-routing.md for full rationale and examples.
 */
const TOOL_KEYWORDS = [
  // Reminders & alarms
  "set reminder",
  "set alarm",
  "set an alarm",
  "wake me",
  "remind",
  "reminder",
  "alarm",
  // Calendar — phrases only (no bare event/calendar/schedule)
  "add event",
  "create event",
  "schedule meeting",
  "on my calendar",
  "my calendar",
  "my schedule",
  "on my schedule",
  "calendar today",
  "what's on my",
  "whats on my",
  // "When's my next meeting?", "Join my next call" (0.14.0: the reply has the meeting's Join button)
  "next meeting",
  "upcoming meeting",
  "next event",
  "upcoming event",
  "next appointment",
  "next call",
  "join my meeting",
  "join the meeting",
  "join my next",
  // Contacts & messaging — space-suffix phrases (not bare call/message/contact)
  "text ",
  "phone ",
  "send a message",
  "send message",
  "message me",
  "message you",
  "message him",
  "message her",
  "message them",
  "message us",
  "message back",
  "email ",
  "contact ",
  // Notes — phrases only (no bare "note"); phone "call …" handled by wantsPhoneCallIntent()
  "add a note",
  // "Add note to …" (no "a") — common speech; avoid matching "add notebook" via space/punctuation after "note"
  "add note ",
  "add note.",
  "add note,",
  "add note:",
  "take a note",
  "take note ",
  "save a note",
  // Same phrases notes.create knows; without them here, "Create a note: …" went to plain chat.
  "create a note",
  "make a note",
  "write a note",
  "new note",
  "write this down",
  "remember this",
  "find note",
  "search note",
  // Web search — explicit
  "search the web",
  "search the internet",
  "search the net",
  "search for",
  "search online",
  "search the",
  "look up online",
  "look it up",
  "look something up",
  "look up",
  "check online",
  "check the web",
  "check the internet",
  "check from the internet",
  "from the internet",
  "from the web",
  "find out online",
  "find online",
  "get information from",
  "get info from the web",
  // Web — time-sensitive / verify (no bare what/who/where/when/why is, no "tell me about")
  "what's the current",
  "what is the current",
  "latest on",
  "latest news",
  "latest about",
  "current information",
  "current time",
  "time now",
  "what is current time",
  "what's current time",
  "what is time now",
  "what's time now",
  "up to date on",
  "is it true that",
  "verify online",
  "fact check",
  // Weather (weather.current, Open-Meteo): weather questions only, see wantsWeatherIntent() for "weather"
  // (no bare "weather", "temperature" or "forecast": "a poem about the weather", "oven temperature", "sales forecast")
  "weather forecast",
  "temperature in",
  "temperature outside",
  "how hot is it",
  "how cold is it",
  "will it rain",
  "is it raining",
  "going to rain",
  "need an umbrella",
  "near me",
  "today's date",
  "todays date",
  "what is today's date",
  "what's today's date",
  "what is todays date",
  "what's todays date",
  "search",
];

const CONTEXT_KEYWORDS = [
  "summarize",
  "what did i",
  "did i save",
  "have i saved",
  "history",
  "memory",
  "notes",
  "meeting",
];

/** Phone-style "call …" without matching programming "recursive call", "function call", etc. */
export function wantsPhoneCallIntent(normalizedLower: string): boolean {
  if (
    /\b(function|method|recursive|error|null|system|api|wrapper|virtual|callback|hook|mock|spy|tail|roll)\s+call\b/.test(
      normalizedLower,
    )
  ) {
    return false;
  }
  // "call mom", "call 911", "call the office"
  return /\bcall\s+[a-z0-9]/.test(normalizedLower);
}

/** "find my note about milk", "search my notes for the wifi password", "show me the note about rent". */
export function wantsNoteSearchIntent(normalizedLower: string): boolean {
  return /\b(find|search|show|list|open|get|look\s+for)\s+(me\s+)?(my|the|all\s+my)\s+notes?\b/.test(normalizedLower);
}

/** Words before "number" that end in "s" but aren't someone's name ("bus number", "this number"). */
const NOT_NAMES = new Set([
  "this", "his", "its", "hers", "ours", "yours", "theirs", "whats", "thats", "todays", "yesterdays", "tomorrows",
  "bus", "gas", "plus", "minus", "series", "status", "sales", "orders", "tickets", "invoices", "previous", "various",
  "famous", "versus", "always", "perhaps", "days", "weeks", "months", "years", "times", "hours", "minutes", "seconds",
  "planets", "students", "users", "votes", "points", "pages", "avogadros", "eulers",
]);

/**
 * "Whats Sarahs number", "my moms mobile number": names typed without the apostrophe. These went to
 * the model, and on Light SmolLM2 360M made up a number (0.14.0). It must be the whole message, so
 * "number" in a longer sentence still goes to the model.
 */
function asksForNumberWithoutApostrophe(normalizedLower: string): boolean {
  const m =
    /^(?:(?:hey|ok|okay|please|can you|could you)\s+)*(?:(?:what'?s|what is|give me|tell me|send me|show me|find|get|look up|i need|do you have|do you know)\s+)?(?:([a-z]+)\s+)?([a-z]{3,})\s+(?:(?:phone|mobile|cell)\s+)?number(?:\s+please)?\s*[?.!]*$/.exec(
      normalizedLower.trim(),
    );
  if (!m) return false;
  const [, before, name = ""] = m;
  if (before && /^(?:the|a|an|this|that|these|those|some|any|which|how)$/.test(before)) return false;
  // "address", "business" and "access" end in "ss", which a possessive never does.
  return /[^s]s$/.test(name) && !NOT_NAMES.has(name);
}

/**
 * Contact number questions: "what's Ali's number", "phone number of Sara", "Ali's mobile number",
 * and the same without the apostrophe.
 * Bare "number" is everywhere ("the number of planets"), so it must follow a possessive or "phone"/"mobile".
 */
export function wantsContactLookupIntent(normalizedLower: string): boolean {
  if (asksForNumberWithoutApostrophe(normalizedLower)) return true;
  if (/\b(phone|mobile|cell|contact)\s+(number|no)\b/.test(normalizedLower)) return true;
  // "find Sara in my contacts", "search my contacts for Ali". Not a bare "my contacts" ("I lost my contacts").
  if (/\b(in|from)\s+(my\s+)?(phone\s+)?contacts?\b/.test(normalizedLower)) return true;
  if (/\b(search|check|look\s+through)\s+(my\s+)?contacts\b/.test(normalizedLower)) return true;
  return /[a-z]'s\s+(phone\s+|mobile\s+|cell\s+)?(number|no|contact)\b/.test(normalizedLower);
}

/**
 * Relative-time reminder phrasing. STT often turns "Remind me" into "Find me".
 */
/**
 * "Add dentist appointment tomorrow at 3pm", "Schedule lunch with Sara on Friday at 1pm": a verb that adds something,
 * an appointment/meeting/event word, and a day or time. The time cue keeps "how do I add an event listener" direct.
 */
/** What "schedule …" or "book …" can name that isn't a calendar event. */
const NOT_EVENTS =
  "(?:reminders?|alarms?|taxis?|cabs?|ubers?|lyfts?|rides?|flights?|trains?|bus|buses|hotels?|rooms?|tables?|tickets?|cars?|seats?|day|days|week|weeks|month|time|life)\\b";

const DAY = "(?:today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday)";

export function wantsCalendarAddIntent(normalizedLower: string): boolean {
  // The add verb must start the request ("Add…", "Can you book…"), so "What should I make for dinner tonight?" stays direct.
  const lead = /^(?:(?:can|could|would) you\s+|please\s+)*/.source;
  // Any name ("Add yoga class … to my calendar", "Schedule weekly standup on Monday at 10 am"): before, only these six
  // words counted, so the rest listed the day's events, or the model claimed it had scheduled them.
  const adds = new RegExp(
    `${lead}(?:(add|create|schedule|book|put|set up|make)\\b[^.?!]{0,50}\\b(appointment|meeting|event|lunch|dinner|interview)s?\\b` +
      `|(add|put|create|schedule|book)\\b[^.?!]{0,60}\\b(to|in|on|into) (my|the) (calendar|diary)\\b` +
      // Not planning, or booking things that aren't events: "Schedule my day tomorrow" added an event called "Day",
      // and "Book a taxi at 6 am" one called "Taxi".
      `|(schedule|book)\\s+(?!(?:me|my|us|our|your)\\b)(?!(?:a |an |the |some )?${NOT_EVENTS})[a-z]` +
      // "Add dentist checkup Monday at 10am": a name, a day and a clock time. It went to the model, which replied
      // "Dentist checkup scheduled for Monday at 10am." and added nothing (emulator, 0.15.0 testing).
      `|add\\s+(?!(?:a |an |the |my )?(?:notes?|${NOT_EVENTS}|memor(?:y|ies)))[a-z][a-z' -]{0,40}\\s(?:on\\s+)?${DAY}\\s+at\\s+\\d{1,2}(?::\\d{2})?\\s?(?:am|pm)\\b)`,
  );
  const when =
    /\b(today|tomorrow|tonight|this (morning|afternoon|evening)|next (week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|on (monday|tuesday|wednesday|thursday|friday|saturday|sunday)|at \d|\d{1,2}(:\d{2})?\s?(am|pm)|\d{1,2}:\d{2})\b/;
  return adds.test(normalizedLower) && when.test(normalizedLower);
}

/**
 * A question about the weather: "what's the weather in…", "weather in Paris", "how's the weather", or a short message
 * like "london weather". Bare "weather" in a longer message ("write a poem about the weather") stays direct, so its
 * text is never sent to the weather service.
 */
export function wantsWeatherIntent(normalizedLower: string): boolean {
  if (!/\bweather\b/.test(normalizedLower)) return false;
  if (/\b(what'?s|what is|how'?s|how is) the weather\b|\bweather (in|for|at|like|today|tomorrow|tonight|now)\b|\b(current|today'?s|tomorrow'?s) weather\b/.test(normalizedLower)) {
    return true;
  }
  return normalizedLower.split(/\s+/).filter(Boolean).length <= 4;
}

/**
 * Clearly asks for a web search: "Search the web for…", "Look it up online". The planner's model can plan no
 * search and then make up the answer, so these always search. Bare "search", "search for" and "look up" don't
 * count ("How does binary search work?"), so that text isn't sent online unless the model plans a search.
 */
export function asksToSearchWeb(normalizedLower: string): boolean {
  return /^(?:(?:hey|hi|ok|okay|please|can you|could you|would you)[\s,]+)*(?:search|check|look|find|google)\b[^.?!]{0,60}\b(?:online|(?:the|from the|on the) (?:web|internet|net))\b/.test(
    normalizedLower.trim(),
  );
}

export function wantsReminderRelativeTimeIntent(normalizedLower: string): boolean {
  if (/\bremind me in \d/.test(normalizedLower)) return true;
  if (/\bremind me after \d/.test(normalizedLower)) return true;
  if (/\bfind me in \d/.test(normalizedLower)) return true;
  if (/\bping me in \d/.test(normalizedLower)) return true;
  if (/\bnotify me in \d/.test(normalizedLower)) return true;
  if (/\bset (a |an |)(timer|alarm) (for|in) \d/.test(normalizedLower)) return true;
  return false;
}

/**
 * "What time is it?", "Can you tell me what time it is?". This has to be the whole message, so "what time
 * is it in Tokyo?" and "how do you say what time is it?" don't get this phone's time. Before 0.15.0 the
 * model answered it and made up a time.
 */
export function asksWhatTimeItIs(normalizedLower: string): boolean {
  return /^(?:(?:hey|hi|hello|ok|okay|please|so|and|excuse me)[\s.!]+|(?:can|could|would) you (?:please )?tell me\s+|do you know\s+|tell me\s+)*what time (?:is it|it is)(?:[\s?.!]+(?:right now|now|currently|here|today|please|thanks|thank you))*[\s?.!]*$/.test(
    normalizedLower.trim().replace(/,/g, " ").replace(/\s+/g, " "),
  );
}

function wantsLocalDateTimeIntent(normalizedLower: string): boolean {
  if (asksWhatTimeItIs(normalizedLower) || placeInTimeQuestion(normalizedLower)) return true;
  return /\b(today('| i)?s date|date today|current date|what('?s| is) the date|what day is it|current time|time now|what('?s| is) the time|local time)\b/.test(
    normalizedLower,
  );
}

/**
 * Phrase keywords use substring search; require a token boundary on the left so
 * "text " does not match inside "con**text** " or "phone " inside "smart**phone** ".
 */
function phraseMatches(input: string, phrase: string): boolean {
  if (phrase.length === 0) return false;
  let from = 0;
  while (from <= input.length) {
    const idx = input.indexOf(phrase, from);
    if (idx === -1) return false;
    const leftOk = idx === 0 || !/[a-z0-9]/.test(input[idx - 1]!);
    if (leftOk) return true;
    from = idx + 1;
  }
  return false;
}

function hasKeywordMatch(input: string, keyword: string): boolean {
  if (keyword.includes(" ")) {
    return phraseMatches(input, keyword);
  }
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(input);
}

export function routeIntent(input: string): IntentType {
  const normalized = normalizeIntentInput(input);
  if (wantsLocalDateTimeIntent(normalized)) return "datetime";
  // Action-oriented tool commands should win when both sets match
  // (e.g. "remind me about the meeting").
  if (TOOL_KEYWORDS.some((k) => hasKeywordMatch(normalized, k))) return "tool";
  if (wantsPhoneCallIntent(normalized)) return "tool";
  if (wantsContactLookupIntent(normalized)) return "tool";
  if (wantsNoteSearchIntent(normalized)) return "tool";
  if (wantsReminderRelativeTimeIntent(normalized)) return "tool";
  if (wantsCalendarAddIntent(normalized)) return "tool";
  if (wantsWeatherIntent(normalized)) return "tool";
  if (CONTEXT_KEYWORDS.some((k) => hasKeywordMatch(normalized, k))) return "context";
  return "direct";
}
