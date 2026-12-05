import { describe, expect, it, vi } from "vitest";
import { runAgenticSearchFlow } from "@/ai/agentic-search-flow";
import { asksToSearchWeb, normalizeIntentInput } from "@/ai/intent-router";
import { buildDeterministicToolReply } from "@/ai/tool-reply";

const asks = (text: string) => asksToSearchWeb(normalizeIntentInput(text));

describe("clear requests to search the web", () => {
  it.each([
    "Search the web for the tallest building in the world",
    "Please search the internet for football scores",
    "Can you look it up online?",
    "Check online for train times",
    "Find out online who won",
  ])("%s", (text) => expect(asks(text)).toBe(true));

  // Forcing a search here would send private text online.
  it.each([
    "How does binary search work?",
    "Search my notes for the wifi password",
    "Search for my keys",
    "Look up Sara in my contacts",
    "I found a job on the internet, what should I wear?",
    "Find my note. I wrote it on the web",
  ])("not: %s", (text) => expect(asks(text)).toBe(false));
});

describe("the search decision", () => {
  const generate = async () => '{"decision":"answer_direct","toolName":null,"query":null,"answer":"One World Tower"}';

  it("can't answer without searching when the user asked for a search", async () => {
    const executeWebSearch = vi.fn(async () => "- Burj Khalifa");
    const result = await runAgenticSearchFlow({ prompt: "Search the web for it", generate, executeWebSearch, mustSearch: true });
    expect(executeWebSearch).toHaveBeenCalledWith("Search the web for it");
    expect(result).toMatchObject({ status: "tool", toolResult: "- Burj Khalifa" });
  });

  it("can otherwise answer directly, without sending anything online", async () => {
    const executeWebSearch = vi.fn(async () => "");
    const result = await runAgenticSearchFlow({ prompt: "search", generate, executeWebSearch });
    expect(executeWebSearch).not.toHaveBeenCalled();
    expect(result.status).toBe("direct");
  });
});

it("shows a failed search's message without the tool name or plan", () => {
  expect(
    buildDeterministicToolReply("search.web: Your phone is offline, so I couldn't reach web search.\nPlan: Execute search.web"),
  ).toBe("Your phone is offline, so I couldn't reach web search.");
});
