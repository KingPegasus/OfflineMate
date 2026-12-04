import { asksToSearchWeb, normalizeIntentInput } from "@/ai/intent-router";
import type { ChatMessage } from "@/types/assistant";
import {
  dropRepeatedWriteSteps,
  filterArgsForTool,
  getToolByName,
  listToolDescriptors,
  matchingTools,
  reconcilePlannerStepsWithKeywordMatch,
  scoreToolMatch,
  selectToolFromInput,
} from "@/tools/tool-registry";

export interface PlannedStep {
  id: string;
  description: string;
  toolName?: string;
  args?: Record<string, string>;
  dependsOn?: string[];
}

interface PlannedPayload {
  steps: unknown[];
}

export interface PlannerInput {
  prompt: string;
  maxSteps?: number;
}

function parsePlanPayload(raw: string): PlannedPayload | null {
  const fenced = raw.match(/```json\s*([\s\S]*?)```/i);
  const payload = fenced?.[1] ?? raw;
  const firstCurly = payload.indexOf("{");
  const lastCurly = payload.lastIndexOf("}");
  if (firstCurly === -1 || lastCurly === -1 || lastCurly <= firstCurly) return null;
  try {
    return JSON.parse(payload.slice(firstCurly, lastCurly + 1)) as PlannedPayload;
  } catch {
    return null;
  }
}

function sanitizeArgs(input: unknown): Record<string, string> {
  if (!input || typeof input !== "object") return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      result[key] = String(value);
    }
  }
  return result;
}

function validatePlan(payload: PlannedPayload | null, maxSteps: number): PlannedStep[] {
  if (!payload || !Array.isArray(payload.steps)) return [];
  const valid: PlannedStep[] = [];
  for (const [index, step] of payload.steps.entries()) {
    if (!step || typeof step !== "object") continue;
    const candidate = step as Record<string, unknown>;
    const toolName = typeof candidate.toolName === "string" ? candidate.toolName : undefined;
    const description =
      typeof candidate.description === "string" && candidate.description.trim().length > 0
        ? candidate.description.trim()
        : `Step ${index + 1}`;
    const tool = toolName ? getToolByName(toolName) : undefined;
    if (toolName && !tool) continue;
    const rawArgs = sanitizeArgs(candidate.args);
    const args = tool ? filterArgsForTool(tool, rawArgs) : rawArgs;
    valid.push({
      id: typeof candidate.id === "string" ? candidate.id : String(index + 1),
      description,
      toolName,
      args,
      dependsOn: Array.isArray(candidate.dependsOn)
        ? candidate.dependsOn.filter((dep): dep is string => typeof dep === "string")
        : undefined,
    });
    if (valid.length >= maxSteps) break;
  }
  return valid;
}

/** The search tool for a clear request to search the web. It's also used when web search is off, to say so. */
function requestedWebSearch(prompt: string) {
  return asksToSearchWeb(normalizeIntentInput(prompt)) ? getToolByName("search.web") : undefined;
}

function fallbackPlanFromPrompt(prompt: string): PlannedStep[] {
  const selected = fallbackToolFor(prompt) ?? requestedWebSearch(prompt);
  if (!selected) {
    return [{ id: "1", description: "Answer directly using available context." }];
  }
  return [
    {
      id: "1",
      description: `Execute ${selected.name}`,
      toolName: selected.name,
      args: { query: prompt, text: prompt },
    },
    { id: "2", description: "Compose a concise response from tool output." },
  ];
}

/**
 * Words that may join two requests ("set an alarm for 7 and add a note…"). Only the planner can split those.
 */
const MAY_BE_SEVERAL_REQUESTS = /\b(and|then|after|also|plus|before|while)\b|[;&+]|[.?!]\s+\S/i;

/** Polite openings before a command: "please", "can you", "hey". */
const POLITE = /^(?:(?:please|pls|hey|ok|okay|now|also)[,!]?\s+)*(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?)?/i;

const WRITE_TOOLS = ["reminders.set", "alarms.set", "calendar.createEvent", "notes.create"];
const LOOKUP_TOOLS = ["calendar.getEvents", "notes.search", "contacts.search", "weather.current", "search.web"];
/** "Make a note…", "Set an alarm…", "Create a reminder…": the thing to make within two words of the verb. */
const MAKE_WHAT = String.raw`\s+(?:me\s+|up\s+)?(?:(?!about\b|for\b|of\b|on\b|in\b|to\b|with\b|how\b|why\b)\S+\s+){0,2}`;

/**
 * Commands, and the tools each can start. A command word alone isn't enough: "Check if my alarm is set" and
 * "Make me a poem about my alarm clock" start with command words, but they don't ask to set an alarm, and skipping
 * the planner set one ("Could not parse alarm time…").
 */
const COMMANDS: { pattern: RegExp; tools: string[] }[] = [
  { pattern: /^remind\b/i, tools: ["reminders.set"] },
  { pattern: /^wake\s+(?:me|us)\b/i, tools: ["alarms.set"] },
  { pattern: new RegExp(String.raw`^(?:set|make|create)${MAKE_WHAT}reminders?\b`, "i"), tools: ["reminders.set"] },
  { pattern: new RegExp(String.raw`^(?:set|make|create)${MAKE_WHAT}alarms?\b`, "i"), tools: ["alarms.set"] },
  { pattern: new RegExp(String.raw`^(?:make|create)${MAKE_WHAT}notes?\b`, "i"), tools: ["notes.create"] },
  {
    pattern: new RegExp(String.raw`^(?:set|make|create)${MAKE_WHAT}(?:events?|meetings?|appointments?)\b`, "i"),
    tools: ["calendar.createEvent"],
  },
  { pattern: /^(?:add|book|schedule|put)\b/i, tools: WRITE_TOOLS },
  { pattern: /^(?:save|note)\b/i, tools: ["notes.create"] },
  { pattern: /^call\b/i, tools: ["contacts.search"] },
  { pattern: /^find\b(?!\s+out\b)/i, tools: ["contacts.search", "notes.search"] },
  { pattern: /^(?:search|look\s+up)\b/i, tools: ["search.web", "notes.search", "contacts.search"] },
  { pattern: /^(?:show|list|check|get)\b/i, tools: LOOKUP_TOOLS },
];
/** Starts like a command but isn't one of the above: "Set the table", "Make me a poem about my alarm clock". */
const OTHER_COMMAND = /^(?:remind|wake|set|make|create|find|tell|teach)\b/i;

/**
 * Questions about how or why something works, and requests to explain: "How do I set an alarm on Android?" is for
 * the model, though "alarm" is a keyword. "How's the weather?" isn't one of these.
 */
const HOW_OR_WHY =
  /^(?:how\s+(?:do|does|did|can|could|should|would|to|come)\b|how\s+i\b|why\b|what\s+(?:does|do|did)\b|what(?:'s|\s+is|\s+are)\s+(?:an?\b|the\s+(?:best|difference|point)\b)|explain\b|(?:tell|show|teach)\s+me\s+(?:how|why|about)\b|is\s+it\s+(?:possible|rude|ok|okay|bad|good)\b|should\b)/i;
/** A question about the user's own calendar: "What's on my calendar tomorrow?", "Do I have meetings today?" */
const CALENDAR_QUESTION =
  /^(?:what(?:'s|\s+is|\s+are)?|whats|when|do\s+i\s+have|any)\b.*\bmy\s+(?:calendar|schedule|events|appointments|meetings)\b/i;
/** A keyword phrase or phrasing, not one common word: "wake me" (9), "weather" (15), "'s number" (40). */
const STRONG_MATCH = 9;

/**
 * Whether the message reads as a request for this tool: `true` yes, `false` it asks for something else (a how or
 * why question, or a command that starts another tool), `undefined` neither.
 */
function readsAsRequestFor(text: string, toolName: string): boolean | undefined {
  const request = text.trim().replace(/[‘’]/g, "'").replace(POLITE, "");
  if (HOW_OR_WHY.test(request)) return false;
  const command = COMMANDS.find(({ pattern }) => pattern.test(request));
  if (command) return command.tools.includes(toolName);
  if (OTHER_COMMAND.test(request)) return false;
  if (CALENDAR_QUESTION.test(request)) return toolName === "calendar.getEvents";
  return undefined;
}

function asksForTool(text: string, toolName: string, score: number): boolean {
  return readsAsRequestFor(text, toolName) ?? score >= STRONG_MATCH;
}

/**
 * The tool to use when planning fails or times out: the keyword match, unless the message asks for something else.
 * "How do I set an alarm on Android?" timed out on the emulator and set an alarm ("Could not parse alarm time…");
 * it gets an answer instead. Other messages keep the keyword match, as before.
 */
export function fallbackToolFor(prompt: string) {
  const tool = selectToolFromInput(prompt);
  if (!tool) return undefined;
  const request = readsAsRequestFor(prompt, tool.name);
  if (request === false) return undefined;
  // A question doesn't set or add anything unless it clearly asks to ("Can you remind me…" is a command):
  // "My alarm at 7am did not ring, why?" set a 7:00 AM alarm on the emulator.
  if (request === undefined && WRITE_TOOLS.includes(tool.name) && QUESTION.test(prompt)) return undefined;
  return tool;
}

/** A question: a question mark, or why/how/what… anywhere ("My alarm did not ring, why"). */
const QUESTION = /\?|\b(?:why|how|what|whats|when|where|which|who)\b/i;

/**
 * The plan for a message that clearly asks for one tool, made without the model. All of these must hold:
 * - one tool's keywords score higher than every other tool's;
 * - nothing suggests a second request ("and", "then", "also"…);
 * - it reads as a request for that tool: a command that starts it ("Remind me…", "Add…", "Call…"), a question
 *   about the user's calendar, or a strong match (a keyword phrase, not one common word like "alarm" or "note");
 * - it isn't a how or why question ("How do I set an alarm?").
 * The tool reads the whole message, as it does when planning times out. A message that only mentions a tool word
 * ("My alarm at 7am didn't ring, why?") still goes to the planner, which may answer without a tool. Planning took
 * more than 20 seconds on the emulator (about 80 characters of prompt a second), so every tool request waited.
 */
export function planWithoutModel(prompt: string): PlannedStep[] | null {
  const text = prompt.trim().replace(/[‘’]/g, "'");
  if (MAY_BE_SEVERAL_REQUESTS.test(text)) return null;
  const ranked = matchingTools(text)
    .map((tool) => ({ tool, score: scoreToolMatch(text, tool) }))
    .sort((a, b) => b.score - a.score);
  if (ranked.length === 0 || (ranked.length > 1 && ranked[1].score >= ranked[0].score)) return null;
  const { tool, score } = ranked[0];
  if (!asksForTool(text, tool.name, score)) return null;
  return [{ id: "1", description: `Execute ${tool.name}`, toolName: tool.name, args: { query: prompt, text: prompt } }];
}

/** The tools for the planner prompt, as compact JSON: indenting it made the prompt about 40% longer. */
export function plannerToolInfo(): string {
  return JSON.stringify(
    listToolDescriptors().map(({ params, ...rest }) => (Object.keys(params).length > 0 ? { ...rest, params } : rest)),
  );
}

function buildPlannerMessages(prompt: string): ChatMessage[] {
  const toolInfo = plannerToolInfo();
  return [
    {
      id: "planner-system",
      role: "system",
      createdAt: Date.now(),
      content:
        "You are a planning module. Return ONLY valid JSON with shape: " +
        '{"steps":[{"id":"1","description":"...","toolName":"tool.name(optional)","args":{"k":"v"},"dependsOn":["1"]}]}. ' +
        "Create up to 4 steps. Use toolName only from the provided tools. Keep args minimal.",
    },
    {
      id: "planner-tools",
      role: "system",
      createdAt: Date.now(),
      content: `Available tools:\n${toolInfo}`,
    },
    {
      id: "planner-user",
      role: "user",
      createdAt: Date.now(),
      content: prompt,
    },
  ];
}

export async function planStepsFromPrompt(
  input: PlannerInput,
  generate: (messages: ChatMessage[]) => Promise<string>,
): Promise<PlannedStep[]> {
  const maxSteps = Math.max(1, Math.min(input.maxSteps ?? 4, 6));
  try {
    const plannerOutput = await generate(buildPlannerMessages(input.prompt));
    const payload = parsePlanPayload(plannerOutput);
    const validated = validatePlan(payload, maxSteps);
    // A plan without any tool would let the model make up what it was asked to look up.
    const skipsSearch = !validated.some((s) => s.toolName) && requestedWebSearch(input.prompt) !== undefined;
    if (validated.length > 0 && !skipsSearch) {
      return reconcilePlannerStepsWithKeywordMatch(input.prompt, validated) as PlannedStep[];
    }
  } catch {
    // Fall through to deterministic fallback.
  }
  return fallbackPlanFromPrompt(input.prompt).slice(0, maxSteps);
}

export interface ExecutedPlanResult {
  toolSummary: string;
  planSummary: string;
}

export async function executePlanSteps(
  steps: PlannedStep[],
  executeTool: (toolName: string, args: Record<string, string>) => Promise<string>,
): Promise<ExecutedPlanResult> {
  const executed: string[] = [];
  const planSummary = steps.map((step) => step.description).join(" -> ");
  // Here rather than in planning: every plan (validated, fallback, timeout) runs through this loop.
  for (const step of dropRepeatedWriteSteps(steps) as PlannedStep[]) {
    if (!step.toolName) continue;
    const output = await executeTool(step.toolName, step.args ?? {});
    executed.push(`${step.toolName}: ${output}`);
  }
  return {
    toolSummary: executed.join("\n"),
    planSummary,
  };
}
