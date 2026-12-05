import { useSettingsStore } from "@/stores/settings-store";
import { setAlarmTool } from "@/tools/alarm-tool";
import { createCalendarTool, getCalendarEventsTool } from "@/tools/calendar-tool";
import { searchContactsTool } from "@/tools/contacts-tool";
import { createNoteTool, searchNotesTool } from "@/tools/notes-tool";
import { setReminderTool } from "@/tools/reminders-tool";
import { webSearchTool } from "@/tools/search-tool";
import { weatherTool } from "@/tools/weather-tool";
import type { ToolResult } from "@/types/assistant";

export interface ToolParamSpec {
  required?: string[];
  optional?: string[];
}

/** Allowed args: query, text (always), plus tool's required/optional params. */
const GLOBAL_ALLOWED_ARGS = ["query", "text"];

export interface Tool {
  name: string;
  description: string;
  keywords: string[];
  params?: ToolParamSpec;
  /** Phrasings keywords can't list ("Add dentist appointment tomorrow"): a match outscores any keyword. */
  matches?: (normalizedLower: string) => boolean;
  execute: (params: Record<string, string>) => Promise<ToolResult>;
  /** How long Chat waits for this tool, if it needs more than the usual 15 seconds. */
  timeoutMs?: number;
}

export const TOOL_REGISTRY: Tool[] = [
  getCalendarEventsTool,
  createCalendarTool,
  setAlarmTool,
  webSearchTool,
  weatherTool,
  searchContactsTool,
  createNoteTool,
  searchNotesTool,
  setReminderTool,
];

/** Exported for planner reconciliation tests. */
const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * Whether `keyword` appears as a whole word in `text`, allowing a plain ending ("events", "scheduled",
 * "calling"). Matching anywhere inside a word sent "my parents, who are in their seventies" to the calendar
 * ("s-event-ies"), which asked for calendar access (Smartest, S23, 0.15.0 testing). A keyword that starts or
 * ends with punctuation ("'s number") is only checked on its word side.
 */
export function containsKeyword(text: string, keyword: string): boolean {
  const startsWithWord = WORD_CHAR.test(keyword.charAt(0));
  const endsWithWord = WORD_CHAR.test(keyword.charAt(keyword.length - 1));
  let from = 0;
  for (;;) {
    const at = text.indexOf(keyword, from);
    if (at < 0) return false;
    const before = at === 0 ? "" : text.charAt(at - 1);
    const rest = text.slice(at + keyword.length);
    const ending = endsWithWord ? (/^(?:s|es|d|ed|ing)?/.exec(rest)?.[0] ?? "") : "";
    const after = rest.charAt(ending.length);
    const startOk = !startsWithWord || !WORD_CHAR.test(before);
    const endOk = !endsWithWord || !WORD_CHAR.test(after);
    if (startOk && endOk) return true;
    from = at + 1;
  }
}

export function scoreToolMatch(input: string, tool: Tool): number {
  const normalized = input
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/\btodays\b/g, "today's")
    .toLowerCase();
  let best = tool.matches?.(normalized) ? 40 : 0;
  for (const keyword of tool.keywords) {
    if (!keyword || keyword.length === 0) continue;
    const k = keyword.toLowerCase();
    if (containsKeyword(normalized, k)) {
      // Prefer longer, more specific matches
      best = Math.max(best, k.length + (k.includes(" ") ? 2 : 0));
    }
  }
  return best;
}

export interface PlannerStepLike {
  id: string;
  description: string;
  toolName?: string;
  args?: Record<string, string>;
  dependsOn?: string[];
}

/** The tools Chat can use now: web search only while it's turned on. */
function availableTools(): Tool[] {
  const webSearchEnabled = useSettingsStore.getState().webSearchEnabled;
  return webSearchEnabled ? TOOL_REGISTRY : TOOL_REGISTRY.filter((t) => t.name !== "search.web");
}

/** Every available tool whose keywords or phrasings appear in the message. */
export function matchingTools(input: string): Tool[] {
  return availableTools().filter((tool) => scoreToolMatch(input, tool) > 0);
}

/** Ranked selection: highest-scoring tool wins. Deterministic for ambiguous prompts. */
export function selectToolFromInput(input: string): Tool | undefined {
  const tools = availableTools();
  let best: Tool | undefined;
  let bestScore = 0;
  for (const tool of tools) {
    const score = scoreToolMatch(input, tool);
    if (score > bestScore) {
      bestScore = score;
      best = tool;
    }
  }
  return best;
}

/**
 * The LLM planner sometimes picks the wrong tool (e.g. reminders.set for "add a note …").
 * When keyword scoring clearly prefers another tool, use it for the first step instead.
 */
/** Tools that change something. A step without its own text reads the whole message, like the step before it. */
const WRITE_TOOLS = new Set(["calendar.createEvent", "notes.create", "alarms.set", "reminders.set"]);

/**
 * Drop a write step that repeats an earlier one for the same message. Gemma 4 E2B planned "Book a meeting with the
 * bank on Friday at 10am" as two calendar.createEvent steps (only titles differed), which added the event twice.
 * Steps with their own text ("at 9 to call mom", "at 5 to buy milk") are separate requests and are kept.
 */
export function dropRepeatedWriteSteps(steps: PlannerStepLike[]): PlannerStepLike[] {
  const seen = new Set<string>();
  return steps.filter((step) => {
    if (!step.toolName || !WRITE_TOOLS.has(step.toolName)) return true;
    const key = `${step.toolName}|${(step.args?.text ?? step.args?.query ?? "").trim().toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function reconcilePlannerStepsWithKeywordMatch(prompt: string, steps: PlannerStepLike[]): PlannerStepLike[] {
  const selected = selectToolFromInput(prompt);
  if (!selected || steps.length === 0) return steps;
  const first = steps[0];
  if (!first?.toolName) return steps;
  const plannerTool = getToolByName(first.toolName);
  if (!plannerTool) return steps;
  if (first.toolName === selected.name) return steps;

  const plannerScore = scoreToolMatch(prompt, plannerTool);
  const selectedScore = scoreToolMatch(prompt, selected);
  if (selectedScore > plannerScore) {
    return [
      {
        ...first,
        toolName: selected.name,
        description: `Execute ${selected.name}`,
        args: { ...(first.args ?? {}), query: prompt, text: prompt },
      },
      ...steps.slice(1),
    ];
  }
  return steps;
}

/** Filter args to only allowed keys per tool schema. */
export function filterArgsForTool(tool: Tool, args: Record<string, string>): Record<string, string> {
  const allowed = new Set(GLOBAL_ALLOWED_ARGS);
  const spec = tool.params;
  if (spec?.required) for (const k of spec.required) allowed.add(k);
  if (spec?.optional) for (const k of spec.optional) allowed.add(k);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(args)) {
    if (allowed.has(k) && (typeof v === "string" || typeof v === "number")) {
      out[k] = String(v);
    }
  }
  return out;
}

export function getToolByName(name: string) {
  return TOOL_REGISTRY.find((tool) => tool.name === name);
}

export function listToolDescriptors() {
  return availableTools().map((tool) => ({
    name: tool.name,
    description: tool.description,
    params: tool.params ?? {},
  }));
}

