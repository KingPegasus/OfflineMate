import type { WebSearchProvider, WebSearchResult } from "./web-search-provider";

const API_BASE = "https://api.duckduckgo.com/";
const HTML_SEARCH_BASE = "https://html.duckduckgo.com/html/";

/**
 * DuckDuckGo often returns empty instant answers and no parseable HTML when it sees React Native's
 * default okhttp User-Agent. Do not send this from Node: datacenter IPs + fake mobile Chrome can get
 * empty responses; default undici UA works there.
 */
const REACT_NATIVE_BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
} as const;

function needsBrowserLikeHeadersForDuckDuckGo(): boolean {
  const nav = (globalThis as { navigator?: { product?: string; userAgent?: string } }).navigator;
  if (nav?.product === "ReactNative") return true;
  const ua = nav?.userAgent ?? "";
  if (/okhttp/i.test(ua)) return true;
  if (/ReactNative/i.test(ua)) return true;
  return false;
}

function duckDuckGoFetchHeaders(accept: string): Record<string, string> {
  if (needsBrowserLikeHeadersForDuckDuckGo()) {
    return { ...REACT_NATIVE_BROWSER_HEADERS, Accept: accept };
  }
  return { Accept: accept };
}

function stripTags(input: string): string {
  // Matching words are bold. A space in place of those tags gave "Scores , Results".
  return input.replace(/<\/?(?:b|strong|em|i)>/gi, "").replace(/<[^>]+>/g, " ");
}

/** A Map, not an object: "&constructor;" must not find an object's built-in properties. */
const NAMED_ENTITIES = new Map([
  ["amp", "&"],
  ["quot", '"'],
  ["apos", "'"],
  ["lt", "<"],
  ["gt", ">"],
  ["nbsp", " "],
]);

/** Decodes each code once, so "&amp;lt;" becomes "&lt;". Unknown or invalid codes are left as they are. */
function decodeHtmlEntities(input: string): string {
  return input.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (match, hex, decimal, name) => {
    if (name) return NAMED_ENTITIES.get(name.toLowerCase()) ?? match;
    const code = hex ? parseInt(hex, 16) : parseInt(decimal, 10);
    const valid = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
    return valid ? String.fromCodePoint(code) : match;
  });
}

function cleanText(input: string): string {
  return decodeHtmlEntities(stripTags(input)).replace(/\s+/g, " ").trim();
}

/** The page a result opens. DuckDuckGo wraps it: "//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.bbc.co.uk…". */
function resultPageUrl(href: string): string | undefined {
  const link = decodeHtmlEntities(href).trim();
  const wrapped = /^(?:https?:)?\/\/duckduckgo\.com\/l\/\?(?:[^#]*&)?uddg=([^&#]+)/i.exec(link)?.[1];
  try {
    return wrapped ? decodeURIComponent(wrapped) : link;
  } catch {
    return undefined;
  }
}

export function parseDuckHtmlResults(html: string): { title?: string; snippet?: string; url?: string }[] {
  const results: { title?: string; snippet?: string; url?: string }[] = [];
  // Each result runs until the next one starts. Looking for its closing tags stopped at the ones after its
  // web address, which come before the description, so every description was lost until 0.15.0.
  // DuckDuckGo uses multiple classes, e.g. class="links_main links_deep result__body"
  const blocks = html.split(/<div[^>]*class="[^"]*\bresult__body\b[^"]*"[^>]*>/).slice(1);

  for (const block of blocks) {
    if (results.length >= 5) break;
    const linkMatch = block.match(
      /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/,
    );
    const snippetMatch = block.match(
      /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/,
    );

    const rawUrl = linkMatch?.[1] ? resultPageUrl(linkMatch[1]) : undefined;
    // Ads open through DuckDuckGo's own page.
    if (rawUrl && /^(?:https?:)?\/\/duckduckgo\.com\/y\.js/i.test(rawUrl)) continue;
    const title = linkMatch?.[2] ? cleanText(linkMatch[2]) : undefined;
    const snippetCandidate = snippetMatch?.[1] ?? snippetMatch?.[2] ?? "";
    const snippet = snippetCandidate ? cleanText(snippetCandidate) : undefined;

    if (!title && !snippet && !rawUrl) continue;
    results.push({ title, snippet, url: rawUrl });
  }
  return results;
}

/** DuckDuckGo Instant Answer API. No key required. Rate limits undocumented. */
export function createDuckDuckGoProvider(): WebSearchProvider {
  return {
    name: "duckduckgo",
    async search(query: string, options?: { timeoutMs?: number }): Promise<WebSearchResult> {
      const timeoutMs = options?.timeoutMs ?? 5000;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const url = `${API_BASE}?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
        const res = await fetch(url, {
          signal: controller.signal,
          headers: duckDuckGoFetchHeaders("application/json"),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          Answer?: string;
          Heading?: string;
          Abstract?: string;
          AbstractText?: string;
          RelatedTopics?: { Text?: string }[];
          Redirect?: string;
        };
        const instantResult: WebSearchResult = {
          answer: data.Answer,
          heading: data.Heading,
          abstract: data.Abstract,
          abstractText: data.AbstractText,
          relatedTopics: data.RelatedTopics,
          url: data.Redirect,
        };
        const hasInstantContent =
          !!instantResult.answer?.trim() ||
          !!instantResult.abstractText?.trim() ||
          !!instantResult.abstract?.trim() ||
          !!instantResult.relatedTopics?.length;
        if (hasInstantContent) {
          return instantResult;
        }

        // Fallback: HTML endpoint often has regular SERP results even when instant API is empty.
        const htmlUrl = `${HTML_SEARCH_BASE}?q=${encodeURIComponent(query)}`;
        const htmlRes = await fetch(htmlUrl, {
          signal: controller.signal,
          headers: duckDuckGoFetchHeaders("text/html,application/xhtml+xml;q=0.9,*/*;q=0.8"),
        });
        if (!htmlRes.ok) throw new Error(`HTTP ${htmlRes.status}`);
        const html = await htmlRes.text();
        const results = parseDuckHtmlResults(html);
        return {
          ...instantResult,
          results,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
