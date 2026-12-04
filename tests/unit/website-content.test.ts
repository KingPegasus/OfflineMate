import fs from "node:fs";
import path from "node:path";

import { ALL_MINILM_L6_V2 } from "react-native-executorch/legacy";

import { getTierAssets } from "@/ai/model-manager";
import { getModelsForTier, MODEL_TIERS } from "@/ai/model-registry";
import { formatBytes } from "@/utils/download-format";

const readPage = (name: string) => fs.readFileSync(path.join(process.cwd(), "website", name), "utf8");

const displaySize = (mb: number) => (mb < 1000 ? `~${mb} MB` : `~${Number((mb / 1000).toFixed(1))} GB`);

const expectedRows = (tier: (typeof MODEL_TIERS)[number]) =>
  getModelsForTier(tier.key)
    .map((m) => `${m.family} ${m.size}: ${displaySize(m.estimatedSizeMb)}`)
    .sort();

describe("website content", () => {
  const home = readPage("index.html");
  const modelsPage = readPage("models.html");

  // The homepage uses the names the app shows (Light, Balanced, Smartest) since 0.14.0.
  it.each(MODEL_TIERS.map((tier) => [tier.label, tier] as const))("homepage lists the %s models from the registry", (name, tier) => {
    const card = home.match(new RegExp(`<article class="tier-card">\\s*<h3>${name}</h3>([\\s\\S]*?)</article>`))?.[1] ?? "";
    const rows = [...card.matchAll(/<li><span><a href="[^"]*">([^<]+)<\/a>(.*?)<\/span><span>([^<]+)<\/span><\/li>/g)];

    expect(rows.map((r) => `${r[1]}: ${r[3]}`).sort()).toEqual(expectedRows(tier));
    expect(rows.filter((r) => r[2].includes("tier-default")).map((r) => r[1])).toEqual([
      `${tier.primary.family} ${tier.primary.size}`,
    ]);
  });

  it.each(MODEL_TIERS.map((tier) => [tier.name, tier] as const))("models page lists the %s models from the registry", (name, tier) => {
    const section = modelsPage.match(new RegExp(`id="${tier.key}-heading"([\\s\\S]*?)</section>`))?.[1] ?? "";
    const rows = [
      ...section.matchAll(/<tr><th scope="row"><a href="[^"]*">([^<]+)<\/a><\/th><td>([^<]+)<\/td><td>(Default|Alternative)<\/td><\/tr>/g),
    ];

    expect(rows.map((r) => `${r[1]}: ${r[2]}`).sort(), name).toEqual(expectedRows(tier));
    expect(rows.filter((r) => r[3] === "Default").map((r) => r[1])).toEqual([`${tier.primary.family} ${tier.primary.size}`]);
  });

  it("every page gets the one shared footer, which links to the social profiles", async () => {
    const { renderIncludes } = await import("../../scripts/website-includes.mjs");
    const websiteDir = path.join(process.cwd(), "website");
    const social = [
      "https://youtube.com/@rhymesolutions",
      "https://www.linkedin.com/company/rhymesolutions",
      "https://www.instagram.com/rhymesolutions/",
    ];
    for (const page of ["index.html", "videos.html", "models.html", "settings.html", "run-ai-offline-on-android.html", "privacy.html", "terms.html"]) {
      const source = readPage(page);
      // The source has only the marker, never its own copy of the footer.
      expect(source, page).toContain("<!--#include footer.html -->");
      expect(source, page).not.toContain('<footer class="site-footer">');
      const built = renderIncludes(source, websiteDir) as string;
      const footers = built.match(/<footer class="site-footer">[\s\S]*?<\/footer>/g) ?? [];
      expect(footers, page).toHaveLength(1);
      for (const url of social) expect(footers[0], `${page} footer`).toContain(`href="${url}"`);
      expect(footers[0]).toContain("iOS coming soon");
    }
  });

  it("the README and website give the first download size that setup shows", () => {
    const readme = fs.readFileSync(path.join(process.cwd(), "README.md"), "utf8");
    // The stand-ins in tests/setup.ts have no web links, so setup's total would leave out their files. Give them
    // links first (only this test file sees the change).
    const links = {
      modelSource: "https://example.com/model.pte",
      tokenizerSource: "https://example.com/tokenizer.json",
      tokenizerConfigSource: "https://example.com/tokenizer_config.json",
    };
    for (const part of [ALL_MINILM_L6_V2, ...MODEL_TIERS.map((tier) => tier.primary.runtime)]) Object.assign(part, links);
    for (const tier of MODEL_TIERS) {
      const size = formatBytes(getTierAssets(tier.key).reduce((sum, asset) => sum + asset.estimatedBytes, 0));
      const card = home.match(new RegExp(`<article class="tier-card">\\s*<h3>${tier.label}</h3>([\\s\\S]*?)</article>`))?.[1] ?? "";
      expect(card, tier.label).toContain(`<dt>Total download</dt><dd>~${size} with the default</dd>`);
      expect(readme, tier.label).toMatch(new RegExp(`\\| ${tier.label} \\|[^\\n]*\\| ~${size.replace(".", "\\.")} \\|`));
    }
  });

  it("serves its own fonts, with their licences, and preloads them", () => {
    const site = path.join(process.cwd(), "website");
    const css = readPage("styles.css");
    const fonts = [...css.matchAll(/url\("(\/fonts\/[^"]+\.woff2)"\)/g)].map((m) => m[1]);
    expect(fonts).toEqual(["/fonts/inter-latin.woff2", "/fonts/outfit-latin.woff2"]);
    for (const file of [...fonts, "/fonts/Inter-OFL.txt", "/fonts/Outfit-OFL.txt"]) {
      expect(fs.existsSync(path.join(site, file)), file).toBe(true);
    }
    expect(css).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    for (const page of fs.readdirSync(site).filter((name) => name.endsWith(".html") && !name.startsWith("google"))) {
      const html = readPage(page);
      expect(html, page).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
      if (page === "404.html") continue;
      const preloads = [...html.matchAll(/<link rel="preload" href="([^"]+\.woff2)" as="font" type="font\/woff2" crossorigin \/>/g)];
      expect(preloads.map((m) => m[1]), page).toEqual(fonts);
    }
  });

  it("the home page links to Google Play and says iOS is coming soon", () => {
    const play = "https://play.google.com/store/apps/details?id=com.offlinemate.app";
    const getSection = home.match(/<section id="get"[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(getSection).toContain(`href="${play}"`);
    expect(home).not.toContain("isn’t on Google Play yet");
    expect(home).not.toContain("Not available on iOS yet");
    expect(home).toContain("iOS coming soon");
  });

  // The homepage has the tour; the Videos page has the tour and every clip.
  const ldGraph = (html: string) =>
    JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? "{}")["@graph"] as {
      "@type": string;
      "@id"?: string;
      uploadDate?: string;
      contentUrl?: string;
    }[];

  it.each(["index.html", "videos.html"])(
    "%s: video structured data has an uploadDate with a time zone (Search Console rejects a bare date)",
    (page) => {
      const videos = ldGraph(readPage(page)).filter((item) => item["@type"] === "VideoObject");
      expect(videos.length).toBeGreaterThanOrEqual(page === "videos.html" ? 8 : 1);
      for (const video of videos) {
        expect(video.uploadDate, video["@id"]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/);
        expect(Number.isNaN(Date.parse(video.uploadDate!))).toBe(false);
      }
    },
  );

  it.each(["index.html", "videos.html"])(
    "%s: every video, poster and caption file exists, and each video has structured data",
    (page) => {
      const html = readPage(page);
      const files = [...html.matchAll(/(?:src|poster)="(\/media\/[^"]+)"/g)].map((m) => m[1]!);
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        expect(fs.existsSync(path.join(process.cwd(), "website", file)), file).toBe(true);
      }
      const contentUrls = ldGraph(html)
        .filter((item) => item["@type"] === "VideoObject")
        .map((v) => new URL(v.contentUrl!).pathname);
      for (const clip of files.filter((f) => f.endsWith(".mp4"))) {
        expect(contentUrls, clip).toContain(clip);
      }
    },
  );

  it("the homepage links to the Videos page, which is in the sitemap", () => {
    expect(home).toContain('href="/videos.html"');
    expect(fs.readFileSync(path.join(process.cwd(), "website/sitemap.xml"), "utf8")).toContain("https://offlinemate.com/videos.html");
  });

  it("FAQ structured data matches the visible answers", () => {
    const jsonLd = JSON.parse(home.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? "{}");
    const faq = jsonLd["@graph"].find((item: { "@type": string }) => item["@type"] === "FAQPage");
    const visible = new Map(
      [...home.matchAll(/<summary>([^<]+)<\/summary>\s*<p>([\s\S]*?)<\/p>/g)].map((m) => [
        m[1],
        m[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
      ]),
    );

    expect(faq.mainEntity).toHaveLength(visible.size);
    for (const entry of faq.mainEntity) {
      expect(visible.get(entry.name), entry.name).toContain(entry.acceptedAnswer.text);
    }
  });

  it("the home page shows one real chat using four tools, with the prompts it shows", () => {
    const html = readPage("index.html");
    expect(html).toContain('src="/screenshots/tools-chat.webp"');
    expect(html).toContain("https://offlinemate.com/screenshots/tools-chat.webp");
    expect(fs.existsSync(path.join(process.cwd(), "website", "screenshots", "tools-chat.webp"))).toBe(true);
    for (const prompt of [
      "Remind me in 20 minutes to stretch",
      "What’s on my calendar tomorrow?",
      "Add a note to pick up bread",
      "What did I save about the dentist?",
    ]) {
      expect(html).toContain(`“${prompt}”`);
    }
  });

  it("the settings page explains every option in the app's Settings tab", () => {
    const page = readPage("settings.html");
    // Normalise line endings: a Windows checkout with core.autocrlf has CRLF files.
    const app = fs.readFileSync(path.join(process.cwd(), "app/(tabs)/settings.tsx"), "utf8").replace(/\r\n/g, "\n");
    // Every option with an info button in the app has a section on the page.
    const titles = [...app.matchAll(/title: "([^"]+)",\n\s+body:/g)].map((m) => m[1]);
    expect(titles.length).toBeGreaterThanOrEqual(7);
    for (const title of titles) expect(page, title).toContain(title);
    expect(page).toContain("/screenshots/settings.webp");
    expect(page).toContain("/screenshots/tablet-settings.webp");
    expect(readPage("index.html")).toContain('href="/settings.html"');
    expect(fs.readFileSync(path.join(process.cwd(), "website/sitemap.xml"), "utf8")).toContain("https://offlinemate.com/settings.html");
  });
});
