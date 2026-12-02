function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function collapseRepeatedLines(text: string): string {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  if (lines.length === 0) return "";
  // Preserve blank lines (paragraph breaks); filter(Boolean) was stripping them

  const deduped: string[] = [];
  let lastLine = "";
  let repeatedCount = 0;
  for (const line of lines) {
    const normalized = line ? normalizeWhitespace(line.toLowerCase()) : "";
    if (normalized === lastLine) {
      repeatedCount += 1;
      if (repeatedCount >= 2) {
        continue;
      }
    } else {
      lastLine = normalized;
      repeatedCount = 0;
    }
    deduped.push(line);
  }
  return deduped.join("\n");
}

export function trimRepeatingSentenceTail(text: string): string {
  const normalized = normalizeWhitespace(text);
  if (!normalized) return "";

  const sentences = normalized
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  if (sentences.length < 3) return text;

  const out: string[] = [];
  const seen = new Map<string, number>();
  for (const sentence of sentences) {
    const key = sentence.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    // Keep at most 2 copies of the same sentence to avoid visible loops.
    if (count <= 2) {
      out.push(sentence);
    }
  }
  // If no repetition was removed, return original to preserve newlines/formatting
  if (out.length === sentences.length) return text;
  return out.join(" ");
}

/**
 * Models can write their own control codes at the start or end of a reply, such as
 * "<|endoftext|><|startoftext|>". Ones inside the text are kept: they can be part of an answer.
 */
export function stripControlCodes(text: string): string {
  const CODES = "(?:<\\|(?:end_?of_?text|start_?of_?text|begin_?of_?text|im_start|im_end|eot_id|end|pad)\\|>\\s*)+";
  return text.replace(new RegExp(`^\\s*${CODES}`, "i"), "").replace(new RegExp(`\\s*${CODES}$`, "i"), "");
}

export function cleanModelOutput(text: string): string {
  const lineCollapsed = collapseRepeatedLines(stripControlCodes(text));
  const sentenceTrimmed = trimRepeatingSentenceTail(lineCollapsed);
  return sentenceTrimmed.trim();
}

/**
 * The model repeated the tool output instead of replying: it starts with a tool name such as
 * "reminders.set" or "notes.create: ...", or it copies the "Payload: {...}" line. Small models do this.
 */
export function looksLikeToolEcho(text: string): boolean {
  const t = text.trim();
  if (/^[a-z]+\.[a-z]+[A-Za-z]*(?::|\s*$)/.test(t)) return true;
  return /\bpayload:\s*\{/i.test(t);
}


/**
 * The model says it set or changed a reminder, but no reminder tool ran, so nothing was set. Asked "I said 10 am"
 * after a reminder at 12:00, LFM 2.5 VL 1.6B replied "Reminder set for 10 am." and the reminder stayed at 12:00.
 */
export function claimsReminderChange(text: string): boolean {
  const t = text.trim();
  return (
    /^(?:(?:ok(?:ay)?|sure|done|got it|sorry|changed)[,.!]?\s*)*(?:it'?s\s+already\s+set\b|(?:your\s+|the\s+)?(?:reminder|alarm)s?\s+(?:is\s+|has been\s+)?(?:set|changed|updated|moved|scheduled|rescheduled|deleted|cancell?ed|removed)\b)/i.test(t) ||
    /\bI(?:'ve| have|'ll| will)?\s+(?:set|changed|updated|moved|scheduled|rescheduled|deleted|cancell?ed|removed)\s+(?:a|the|your|it|that)\s*(?:reminder|alarm)?\b/i.test(t) && /\b(?:reminder|alarm)\b/i.test(t)
  );
}

export const NO_REMINDER_CHANGED =
  'I haven\'t set, changed or deleted a reminder. Say the whole reminder, for example "Remind me on Saturday at 10 am to go to the bookshop."';
