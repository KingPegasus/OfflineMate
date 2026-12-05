import { describe, expect, it, vi } from "vitest";
import { createDuckDuckGoProvider, parseDuckHtmlResults } from "@/tools/providers/duckduckgo-provider";

describe("duckduckgo html parser", () => {
  it("extracts title, snippet, and url", () => {
    const html = `
      <div class="result results_links results_links_deep web-result">
        <div class="result__body">
          <h2 class="result__title">
            <a class="result__a" href="https://example.com/page">Example &amp; Result</a>
          </h2>
          <a class="result__snippet">A short &quot;snippet&quot; for testing.</a>
        </div>
      </div>
    `;
    const parsed = parseDuckHtmlResults(html);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toEqual({
      title: "Example & Result",
      snippet: 'A short "snippet" for testing.',
      url: "https://example.com/page",
    });
  });

  // The real page's layout. The web address closes two <div>s before the description, and the old code
  // stopped there, so every description was lost.
  it("reads descriptions and real web addresses from the current page layout", () => {
    const result = (site: string, title: string, text: string) => `
      <div class="result results_links results_links_deep web-result "> <div class="links_main links_deep result__body">
        <h2 class="result__title"> <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2F${site}%2Fpage%3Fa%3D1%26b%3D2&amp;rut=6a98">${title}</a> </h2>
        <div class="result__extras"> <div class="result__extras__url"> <a class="result__url" href="//duckduckgo.com/l/?uddg=x"> ${site} </a> </div> </div>
        <a class="result__snippet" href="//duckduckgo.com/l/?uddg=x">${text}</a> <div class="clear"></div> </div> </div>`;
    const ad = `<div class="result result--ad"> <div class="links_main result__body"><a class="result__a" href="//duckduckgo.com/y.js?ad_domain=shop.example&amp;x=1">Buy now</a>
      <a class="result__snippet">An advert</a></div></div>`;
    const html = ad + result("a.example.com", "First", "It has <b>394,324</b> people.") + result("b.example.com", "Second", "Latest <b>Scores</b>, <b>Results</b>: more<br>text.");
    expect(parseDuckHtmlResults(html)).toEqual([
      { title: "First", snippet: "It has 394,324 people.", url: "https://a.example.com/page?a=1&b=2" },
      { title: "Second", snippet: "Latest Scores, Results: more text.", url: "https://b.example.com/page?a=1&b=2" },
    ]);
  });

  // Found testing 0.15.0: a result's title was shown as "The world&#x27;s 100 tallest buildings".
  it("decodes number codes and decodes each code only once", () => {
    const title = (text: string) =>
      parseDuckHtmlResults(
        `<div class="result__body"><a class="result__a" href="https://example.com">${text}</a></div></div>`,
      )[0]?.title;
    expect(title("The world&#x27;s 100 tallest")).toBe("The world's 100 tallest");
    expect(title("It&#39;s &#8212; &#X1F600; &apos;ok&apos;")).toBe("It's \u2014 \u{1F600} 'ok'");
    expect(title("Use &amp;lt; and &amp;#39;")).toBe("Use &lt; and &#39;");
    expect(title("&constructor; &valueOf;")).toBe("&constructor; &valueOf;");
    expect(title("&bogus; &#0; &#xD800; &#x110000;")).toBe("&bogus; &#0; &#xD800; &#x110000;");
  });

  it("returns empty array when no result blocks are found", () => {
    expect(parseDuckHtmlResults("<html><body>No results</body></html>")).toEqual([]);
  });

  it("uses a browser-like User-Agent on React Native so DDG returns parseable HTML", async () => {
    const calls: { url: string; headers?: HeadersInit }[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push({ url, headers: init?.headers });
      if (url.includes("api.duckduckgo.com")) {
        return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response("<html><body></body></html>", { status: 200, headers: { "Content-Type": "text/html" } });
    }) as typeof fetch;

    const prev = (globalThis as { navigator?: unknown }).navigator;
    Object.defineProperty(globalThis, "navigator", {
      value: { product: "ReactNative" },
      configurable: true,
      writable: true,
    });
    try {
      const provider = createDuckDuckGoProvider();
      await provider.search("population of Tokyo", { timeoutMs: 5000 });
    } finally {
      globalThis.fetch = origFetch;
      Object.defineProperty(globalThis, "navigator", {
        value: prev,
        configurable: true,
        writable: true,
      });
    }

    expect(calls.length).toBeGreaterThanOrEqual(2);
    const h = calls[0]?.headers;
    const ua =
      h && typeof h === "object" && !(h instanceof Headers)
        ? (h as Record<string, string>)["User-Agent"]
        : new Headers(h as HeadersInit).get("User-Agent");
    expect(ua).toMatch(/Chrome/);
  });

  it("parses DuckDuckGo multi-class markup (links_main links_deep result__body)", () => {
    const html = `
      <div class="links_main links_deep result__body">
        <h2 class="result__title">
          <a rel="nofollow" class="result__a" href="https://example.com/coffee">Best Coffee Near Me</a>
        </h2>
        <a class="result__snippet">Find nearby coffee shops.</a>
      </div>
    </div>
    `;
    const parsed = parseDuckHtmlResults(html);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.title).toBe("Best Coffee Near Me");
    expect(parsed[0]?.url).toContain("example.com");
  });
});
