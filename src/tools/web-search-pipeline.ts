import { createDuckDuckGoProvider } from "@/tools/providers/duckduckgo-provider";
import { webResultLinks } from "@/tools/web-results";
import { buildLocalDateTimeAnswer } from "@/utils/local-datetime";

const provider = createDuckDuckGoProvider();
const MAX_OUTPUT_CHARS = 2000;

/** Empty-SERP UX prefix; chat skips LLM synthesis so this string is shown verbatim. */
export const WEB_SEARCH_NO_RESULTS_PREFIX = "No web results found for that query.";

function buildSearchSummary(result: {
  answer?: string;
  heading?: string;
  abstract?: string;
  abstractText?: string;
  relatedTopics?: { Text?: string }[];
  results?: { title?: string; snippet?: string; url?: string }[];
}): string {
  const parts: string[] = [];
  if (result.answer?.trim()) {
    parts.push(result.answer.trim());
  }
  const text = result.abstractText || result.abstract;
  if (text && text.trim()) {
    parts.push(text.trim());
  }
  if (parts.length === 0 && result.heading?.trim()) {
    parts.push(result.heading.trim());
  }
  const topics = result.relatedTopics ?? [];
  for (let i = 0; i < Math.min(topics.length, 5); i++) {
    const t = topics[i]?.Text?.trim();
    if (t) parts.push(`- ${t}`);
  }
  const links = result.results ?? [];
  for (let i = 0; i < Math.min(links.length, 4); i++) {
    const item = links[i];
    const title = item.title?.trim();
    const snippet = item.snippet?.trim();
    if (title && snippet) {
      parts.push(`- ${title}: ${snippet}`);
    } else if (snippet) {
      parts.push(`- ${snippet}`);
    } else if (title) {
      parts.push(`- ${title}`);
    }
  }
  const joined = parts.join("\n");
  return joined.length > MAX_OUTPUT_CHARS ? joined.slice(0, MAX_OUTPUT_CHARS) + "…" : joined;
}

export type WebSearchPipelineResult = Awaited<ReturnType<typeof runWebSearchPipeline>>;

/**
 * DuckDuckGo fetch + the same summarization and local date/time shortcuts as the in-app search.web tool.
 * No Settings / Expo — safe to import from Node (CLI, live tests).
 */
export async function runWebSearchPipeline(params: Record<string, string>) {
  const query = (params.query || params.text || "").trim();
  if (!query) {
    return {
      ok: false as const,
      message: "What would you like to search for?",
      errorCode: "PARSE_FAILURE" as const,
    };
  }
  const localAnswer = buildLocalDateTimeAnswer(query);
  if (localAnswer) {
    return {
      ok: true as const,
      message: localAnswer,
      payload: { query, source: "local_datetime" },
    };
  }
  try {
    const result = await provider.search(query, { timeoutMs: 10000 });
    const summary = buildSearchSummary(result);
    if (!summary) {
      const nearMe = /\bnear\s+me\b/i.test(query);
      const message = nearMe
        ? `${WEB_SEARCH_NO_RESULTS_PREFIX} Try adding a city or place (e.g. 'coffee near Seattle').`
        : `${WEB_SEARCH_NO_RESULTS_PREFIX} Try a more specific phrase.`;
      return {
        ok: true as const,
        message,
      };
    }
    return {
      ok: true as const,
      message: summary,
      links: webResultLinks((result.results ?? []).slice(0, 4)),
      payload: { query, hasAbstract: !!result.abstract, resultCount: result.results?.length ?? 0 },
    };
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e));
    console.warn("[OfflineMate] Web search failed:", err.name, err.message);
    const isNetwork =
      err.name === "AbortError" ||
      err.message?.toLowerCase().includes("network") ||
      err.message?.toLowerCase().includes("fetch");
    return {
      ok: false as const,
      message: isNetwork
        ? "Internet unavailable. Please check your connection and try again."
        : `Search failed: ${err.message}`,
      errorCode: isNetwork ? ("NETWORK_UNAVAILABLE" as const) : ("UNKNOWN" as const),
      retryable: true,
    };
  }
}
