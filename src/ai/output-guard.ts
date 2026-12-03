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

const LATEX_SYMBOLS: Record<string, string> = {
  times: "×",
  div: "÷",
  cdot: "·",
  pm: "±",
  mp: "∓",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  ne: "≠",
  neq: "≠",
  approx: "≈",
  pi: "π",
  infty: "∞",
  degree: "°",
  circ: "°",
  rightarrow: "→",
  to: "→",
  implies: "⇒",
  quad: " ",
  qquad: " ",
};

/** An innermost `{...}` group, so nested commands are replaced from the inside out. */
const GROUP = String.raw`\{([^{}]*)\}`;

function wrapIfNeeded(x: string): string {
  const t = x.trim();
  return /^[\w.]+$/.test(t) ? t : `(${t})`;
}

function mathToPlain(math: string): string {
  let t = math;
  for (let pass = 0; pass < 5; pass++) {
    const before = t;
    t = t
      .replace(new RegExp(String.raw`\\(?:boxed|textbf)\s*` + GROUP, "g"), "**$1**")
      .replace(new RegExp(String.raw`\\(?:text|mathrm|mathbf|mathit|operatorname)\s*` + GROUP, "g"), "$1")
      .replace(new RegExp(String.raw`\\[dt]?frac\s*` + GROUP + String.raw`\s*` + GROUP, "g"), (_m, a: string, b: string) => `${wrapIfNeeded(a)}/${wrapIfNeeded(b)}`)
      .replace(new RegExp(String.raw`\\sqrt\s*` + GROUP, "g"), (_m, a: string) => `√${wrapIfNeeded(a)}`)
      .replace(new RegExp(String.raw`\^\s*` + GROUP, "g"), "^$1")
      .replace(new RegExp(String.raw`_\s*` + GROUP, "g"), "_$1");
    if (t === before) break;
  }
  return t
    .replace(/\\left\s*([([|])/g, "$1")
    .replace(/\\right\s*([)\]|])/g, "$1")
    .replace(/\^\s*\\circ/g, "°")
    .replace(/\\([a-zA-Z]+)/g, (m, name: string) => LATEX_SYMBOLS[name] ?? m)
    .replace(/\\[,;:! ]/g, " ")
    .replace(/\\%/g, "%")
    .replace(/\\\$/g, "$");
}

/**
 * Models write math as LaTeX, such as "\[ \boxed{144} \]" (Balanced, testing 0.15.0 on a Galaxy S23), and
 * Chat shows text as it is. This turns common math markup into plain text: "**144**", "×", "3/4", "√16".
 * Code (`...` and ``` blocks) is left alone, and so are prices: "$5 and $10" has no LaTeX command in it.
 */
export function latexToPlainText(text: string): string {
  if (!/\\[a-zA-Z[(%]|\$\$/.test(text)) return text;
  return text
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      let t = part
        .replace(/\$\$([\s\S]+?)\$\$/g, (_m, m: string) => mathToPlain(m.trim()))
        .replace(/\\\[([\s\S]+?)\\\]/g, (_m, m: string) => mathToPlain(m.trim()))
        .replace(/\\\(([\s\S]+?)\\\)/g, (_m, m: string) => mathToPlain(m.trim()))
        .replace(/\$([^$\n]*\\[a-zA-Z][^$\n]*)\$/g, (_m, m: string) => mathToPlain(m.trim()));
      // Commands outside the markers: "5 \text{ cm}", "\boxed{\frac{1}{2}}". Unknown ones, such as the
      // "\Users" in a Windows path, are kept.
      if (/\\[a-zA-Z%]/.test(t)) t = mathToPlain(t);
      // Spaces left where a command was ("5  cm"), not indentation at the start of a line.
      return t === part ? part : t.replace(/(\S)[ \t]{2,}/g, "$1 ");
    })
    .join("");
}

export function cleanModelOutput(text: string): string {
  const lineCollapsed = collapseRepeatedLines(latexToPlainText(stripControlCodes(text)));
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
    /^(?:(?:ok(?:ay)?|sure|done|got it|sorry|changed)[,.!]?\s*)*(?:it'?s\s+already\s+set\b|(?:your\s+|the\s+)?(?:reminder|alarm)s?\s+(?:is\s+|has been\s+)?(?:set|changed|updated|moved|scheduled|rescheduled)\b)/i.test(t) ||
    /\bI(?:'ve| have|'ll| will)?\s+(?:set|changed|updated|moved|scheduled|rescheduled)\s+(?:a|the|your|it|that)\s*(?:reminder|alarm)?\b/i.test(t) && /\b(?:reminder|alarm)\b/i.test(t)
  );
}

export const NO_REMINDER_CHANGED =
  'I haven\'t set or changed a reminder. Say the whole reminder, for example "Remind me on Saturday at 10 am to go to the bookshop."';

/**
 * The model says it deleted a reminder ("Your reminder has been cancelled.", "I've deleted the reminder."), but the
 * app didn't, as when "cancel that" has no word "reminder". Not explanations such as "A reminder is cancelled if…".
 */
export function claimsReminderDelete(text: string): boolean {
  const t = text.trim();
  return (
    /^(?:(?:ok(?:ay)?|sure|done|got it)[,.!]?\s*)*(?:your\s+|the\s+|that\s+)?(?:reminder|alarm)s?\s+(?:has|have)\s+been\s+(?:deleted|cancell?ed|removed)\b/i.test(t) ||
    (/\bI(?:'ve| have)?\s+(?:deleted|cancell?ed|removed)\s+(?:the|your|it|that|all|them)\b/i.test(t) && /\b(?:reminder|alarm)s?\b/i.test(t))
  );
}

export const NO_REMINDER_DELETED =
  'I haven\'t deleted a reminder. To delete one, say for example "delete reminder 1". To see them, ask "What reminders do I have?"';
