import type { Tool } from "@/tools/tool-registry";
import { useSettingsStore } from "@/stores/settings-store";
import { runWebSearchPipeline } from "@/tools/web-search-pipeline";
import { connectionProblemMessage } from "@/utils/network-status";

export { WEB_SEARCH_NO_RESULTS_PREFIX, runWebSearchPipeline } from "@/tools/web-search-pipeline";
export type { WebSearchPipelineResult } from "@/tools/web-search-pipeline";

export const webSearchTool: Tool = {
  name: "search.web",
  description: "Search the web for current information. Requires internet.",
  keywords: [
    // Explicit search / lookup
    "search the web",
    "search the internet",
    "search the net",
    "search for",
    "search online",
    "search",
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
    // Question / factual intent (omit bare "what is" — definitional Qs handled on-device)
    "what's the current",
    "what is the current",
    // Current / latest
    "latest on",
    "latest news",
    "latest about",
    "current information",
    "current date",
    "today's date",
    "todays date",
    "current time",
    "time now",
    "what is current time",
    "what's current time",
    "what is time now",
    "what's time now",
    "up to date on",
    // Verification / fact-check
    "is it true that",
    "verify online",
    "fact check",
    "near me",
  ],
  params: { optional: ["query"] },
  execute: async (params) => {
    if (!useSettingsStore.getState().webSearchEnabled) {
      return {
        ok: false,
        message: "Web search is turned off. Turn it on in OfflineMate's Settings tab to search the internet.",
        errorCode: "PERMISSION_DENIED",
      };
    }
    const result = await runWebSearchPipeline(params);
    // The pipeline also runs outside the app, so it can't check whether the phone is online.
    return result.errorCode === "NETWORK_UNAVAILABLE"
      ? { ...result, message: await connectionProblemMessage("web search") }
      : result;
  },
};
