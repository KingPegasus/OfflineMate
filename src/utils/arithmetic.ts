/**
 * Answers a message that is only a sum, such as "What is 12 x13 - 12", without the model. Found testing
 * 0.15.0: Balanced (LFM 2.5 VL 1.6B) answered that question with "144" in LaTeX on a Galaxy S23, and on the
 * Pixel emulator with a long "distributive property" reply that never gave the number. Which reply came
 * depended on the earlier messages and on chance.
 *
 * The sum is read step by step and never run as code. Anything it can't read for certain (words, letters,
 * dates, phone numbers) returns null, and the model answers as before.
 */

type Token =
  | { kind: "num"; value: number; text: string }
  | { kind: "op"; op: "+" | "-" | "*" | "/" | "^" }
  | { kind: "(" }
  | { kind: ")" }
  | { kind: "percentOf" };

/** Words around the sum: "What is", "Can you calculate", "please", "equal?". */
const LEAD =
  /^(?:(?:hey|hi|ok|okay|so|please|quick question)[\s,!.:]+)*(?:(?:can|could|would) you (?:please )?(?:tell me |work out |calculate |compute |solve |do )?|please |)(?:what(?:'s|’s| is|s)|whats|how much is|how much does|calculate|compute|work out|solve|evaluate|tell me)?\s*/;
const TAIL = /\s*(?:=|equals?|is equal to|make|makes)?\s*(?:please|thanks|thank you)?[\s?.!=]*$/;

const WORD_OPS: [RegExp, string][] = [
  [/\bmultiplied by\b/g, " * "],
  [/\bdivided by\b/g, " / "],
  [/\bto the power of\b/g, " ^ "],
  [/\bplus\b/g, " + "],
  [/\bminus\b/g, " - "],
  [/\btimes\b/g, " * "],
  [/\bpercent of\b/g, " % of "],
];

function tokenize(expr: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const rest = expr.slice(i);
    const space = /^\s+/.exec(rest);
    if (space) {
      i += space[0].length;
      continue;
    }
    const num = /^(?:\d+(?:\.\d+)?|\.\d+)/.exec(rest);
    if (num) {
      // "0.15.0" or "1.2.3": a version number, not a sum.
      if (/^\.\d/.test(rest.slice(num[0].length))) return null;
      tokens.push({ kind: "num", value: Number(num[0]), text: num[0] });
      i += num[0].length;
      continue;
    }
    const pct = /^%\s*of\b/.exec(rest);
    if (pct) {
      tokens.push({ kind: "percentOf" });
      i += pct[0].length;
      continue;
    }
    const c = expr[i]!;
    if (c === "*" && expr[i + 1] === "*") {
      tokens.push({ kind: "op", op: "^" });
      i += 2;
      continue;
    }
    if (c === "x" || c === "×" || c === "*") {
      // "x" means times only between numbers or brackets: "12 x13", "(2+3) x 4". "2x + 3" is algebra.
      const prev = tokens[tokens.length - 1];
      const next = /^[x×*]\s*([\d.(])/.exec(rest);
      if (!prev || (prev.kind !== "num" && prev.kind !== ")") || !next) return null;
      tokens.push({ kind: "op", op: "*" });
      i += 1;
      continue;
    }
    if (c === "+") tokens.push({ kind: "op", op: "+" });
    else if (c === "-" || c === "−" || c === "–") tokens.push({ kind: "op", op: "-" });
    else if (c === "/" || c === "÷") tokens.push({ kind: "op", op: "/" });
    else if (c === "^") tokens.push({ kind: "op", op: "^" });
    else if (c === "(") tokens.push({ kind: "(" });
    else if (c === ")") tokens.push({ kind: ")" });
    else return null;
    i += 1;
  }
  return tokens;
}

class DivideByZero extends Error {}

/** Recursive descent: + and - < * and / < ^ (right to left) < unary minus < numbers, brackets and "% of". */
function evaluate(tokens: Token[]): number | null {
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (t: Token | undefined, ...ops: string[]): t is { kind: "op"; op: "+" | "-" | "*" | "/" | "^" } =>
    t?.kind === "op" && ops.includes(t.op);

  function sum(): number {
    let v = product();
    while (isOp(peek(), "+", "-")) {
      const op = (tokens[pos++] as { op: string }).op;
      const r = product();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  }
  function product(): number {
    let v = power();
    while (isOp(peek(), "*", "/")) {
      const op = (tokens[pos++] as { op: string }).op;
      const r = power();
      if (op === "/" && r === 0) throw new DivideByZero();
      v = op === "*" ? v * r : v / r;
    }
    return v;
  }
  function power(): number {
    const base = unary();
    if (isOp(peek(), "^")) {
      pos++;
      return base ** power();
    }
    return base;
  }
  function unary(): number {
    if (isOp(peek(), "-")) {
      pos++;
      return -unary();
    }
    if (isOp(peek(), "+")) {
      pos++;
      return unary();
    }
    return percentOf();
  }
  function percentOf(): number {
    const v = atom();
    if (peek()?.kind === "percentOf") {
      pos++;
      return (v / 100) * atom();
    }
    return v;
  }
  function atom(): number {
    const t = tokens[pos++];
    if (t?.kind === "num") return t.value;
    if (t?.kind === "(") {
      const v = sum();
      if (tokens[pos++]?.kind !== ")") throw new Error("bracket");
      return v;
    }
    throw new Error("number expected");
  }

  try {
    const v = sum();
    return pos === tokens.length ? v : null;
  } catch (e) {
    if (e instanceof DivideByZero) throw e;
    return null;
  }
}

function formatNumber(n: number): string {
  if (Object.is(n, -0)) return "0";
  if (Number.isInteger(n)) return String(n);
  // 10 significant digits hides float noise such as 0.1 + 0.2 = 0.30000000000000004.
  return String(Number(n.toPrecision(10)));
}

function showSum(tokens: Token[]): string {
  let out = "";
  tokens.forEach((t, idx) => {
    const prev = tokens[idx - 1];
    const unaryMinus = t.kind === "op" && t.op === "-" && (!prev || prev.kind === "op" || prev.kind === "(" || prev.kind === "percentOf");
    if (t.kind === "num") out += t.text;
    else if (t.kind === "(") out += "(";
    else if (t.kind === ")") out += ")";
    else if (t.kind === "percentOf") out += "% of ";
    else if (unaryMinus) out += "-";
    else out += ` ${{ "+": "+", "-": "-", "*": "×", "/": "÷", "^": "^" }[t.op]} `;
  });
  return out.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/\s+/g, " ").trim();
}

/**
 * The answer to a message that is only a sum ("What is 12 x13 - 12", "15% of 80", "144 divided by 12"),
 * such as "12 × 13 - 12 = 144", or null when the message isn't one.
 */
export function answerArithmetic(message: string): string | null {
  let text = message.trim().toLowerCase().replace(/\s+/g, " ");
  if (!text || text.length > 120) return null;
  text = text.replace(/(\d),(?=\d{3}\b)/g, "$1"); // 1,000
  for (const [re, op] of WORD_OPS) text = text.replace(re, op);
  text = text.replace(/\bpercent\b/g, "%");
  const expr = text.replace(LEAD, "").replace(TAIL, "").trim();
  if (!expr || /[a-wyz]/.test(expr.replace(/% of/g, ""))) return null;
  // Dates and phone numbers: "12/25/2026", "2026-12-04", "555-123-4567".
  if (/^\d+(?:[-/]\d+){2,}$/.test(expr)) return null;
  const tokens = tokenize(expr);
  if (!tokens || !tokens.some((t) => t.kind === "op" || t.kind === "percentOf")) return null;
  if (!tokens.some((t) => t.kind === "num")) return null;
  // "9/11", "24/7": names more often than sums. A bare fraction that doesn't divide evenly goes to the model.
  const fraction = /^(\d+)\/(\d+)$/.exec(expr);
  if (fraction && Number(fraction[2]) !== 0 && Number(fraction[1]) % Number(fraction[2]) !== 0) return null;
  let value: number | null;
  try {
    value = evaluate(tokens);
  } catch {
    return "You can't divide by zero.";
  }
  if (value === null || !Number.isFinite(value) || Math.abs(value) >= 1e15) return null;
  return `${showSum(tokens)} = ${formatNumber(value)}`;
}
