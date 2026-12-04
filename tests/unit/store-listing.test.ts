import fs from "node:fs";
import path from "node:path";
import { ALL_MINILM_L6_V2 } from "react-native-executorch/legacy";
import { getTierAssets } from "@/ai/model-manager";
import { getModelsForTier, MODEL_TIERS, modelSupportsVision } from "@/ai/model-registry";
import { formatBytes } from "@/utils/download-format";

// Normalise line endings: a Windows checkout with core.autocrlf has CRLF files.
const listing = fs
  .readFileSync(path.join(process.cwd(), "assets", "play-store-listing", "listing.md"), "utf8")
  .replace(/\r\n/g, "\n");

function block(name: string): string {
  const match = listing.match(new RegExp(`<!-- listing:${name} -->\\n([\\s\\S]*?)\\n<!-- /listing:${name} -->`));
  if (!match) throw new Error(`listing block ${name} missing`);
  return match[1]!;
}

describe("Play store listing text", () => {
  it.each([
    ["title", 30],
    ["short", 80],
    ["full", 4000],
    ["whatsnew", 500],
  ] as const)("%s fits Play's %i-character limit", (name, max) => {
    expect([...block(name)].length).toBeLessThanOrEqual(max);
  });

  it("names every vision model the app offers", () => {
    const full = block("full");
    for (const tier of MODEL_TIERS) {
      for (const model of getModelsForTier(tier.key).filter(modelSupportsVision)) {
        expect(full, `${model.family} ${model.size}`).toContain(`${model.family} ${model.size}`);
      }
    }
  });

  it("gives the first download sizes setup shows: each size's default, and the largest", () => {
    const models = MODEL_TIERS.flatMap((t) => getModelsForTier(t.key));
    // The stand-ins in tests/setup.ts have no web links, so setup's total would leave out their files. Give them
    // links first (only this test file sees the change).
    const links = {
      modelSource: "https://example.com/model.pte",
      tokenizerSource: "https://example.com/tokenizer.json",
      tokenizerConfigSource: "https://example.com/tokenizer_config.json",
    };
    for (const part of [ALL_MINILM_L6_V2, ...models.map((m) => m.runtime)]) Object.assign(part, links);
    const total = (tier: (typeof MODEL_TIERS)[number]["key"], id?: string) =>
      getTierAssets(tier, id).reduce((sum, asset) => sum + asset.estimatedBytes, 0);

    const [light, balanced, smartest] = MODEL_TIERS.map((t) => formatBytes(total(t.key)));
    const largest = Math.max(...MODEL_TIERS.flatMap((t) => getModelsForTier(t.key).map((m) => total(t.key, m.id))));
    // Smartest's default (Gemma 4 E2B multimodal) is the largest of all, so no "up to" is needed.
    expect(smartest).toBe(formatBytes(largest));
    expect(block("full")).toContain(`The first download is about ${light} (Light), ${balanced} (Balanced) or ${smartest} (Smartest)`);
  });

  it("uses the app's size names, not the old tier names", () => {
    expect(`${block("full")}\n${block("whatsnew")}`).not.toMatch(/\b(Lite|Standard|Full) \(|\btiers?\b|On Standard and Full/i);
  });

  it("has exactly the listed screenshots, at the right sizes", () => {
    const root = path.join(process.cwd(), "assets", "play-store-listing", "screenshots");
    const pngInfo = (file: string) => {
      const header = fs.readFileSync(file);
      // Byte 25 is the colour type: 2 = RGB, 6 = RGB with a transparency channel, which Play doesn't allow.
      return { size: [header.readUInt32BE(16), header.readUInt32BE(20)], colourType: header[25] };
    };
    const phone = [...listing.matchAll(/`(phone-\d\d-[a-z-]+\.png)`/g)].map((m) => m[1]!);
    const tab7 = [...listing.matchAll(/`(tab7-\d\d-[a-z-]+)`/g)].map((m) => `${m[1]!}.png`);
    const sets = [
      ["phone", phone, [1080, 1920]],
      ["tablet/tablet7", tab7, [1920, 1080]],
      ["tablet/tablet10", tab7.map((f) => f.replace("tab7-", "tab10-")), [2560, 1440]],
    ] as const;
    expect(phone.length).toBeGreaterThanOrEqual(4); // Play allows 2-8; 4+ is needed for promotion
    expect(phone.length).toBeLessThanOrEqual(8);
    expect(tab7).toHaveLength(6);
    for (const [dir, files, size] of sets) {
      expect(fs.readdirSync(path.join(root, dir)).sort(), dir).toEqual([...files].sort());
      for (const file of files) {
        expect(pngInfo(path.join(root, dir, file)), file).toEqual({ size: [...size], colourType: 2 });
      }
    }

    // Play's foldable rules: 3-8 images, sides 960-3840 px, and at least one each of 1:1, 4:3 and 10:16.
    const fold = [...listing.matchAll(/`(fold-\d\d-[a-z]+-\d+x\d+\.png)`/g)].map((m) => m[1]!);
    expect(fold).toHaveLength(7);
    expect(fs.readdirSync(path.join(root, "foldable")).sort()).toEqual([...fold].sort());
    for (const file of fold) {
      const { size, colourType } = pngInfo(path.join(root, "foldable", file));
      const [w, h] = size as [number, number];
      const [rw, rh] = file.match(/(\d+)x(\d+)\.png$/)!.slice(1).map(Number) as [number, number];
      expect(w * rh, `${file} is ${w}x${h}`).toBe(h * rw);
      expect(Math.min(w, h), file).toBeGreaterThanOrEqual(960);
      expect(Math.max(w, h), file).toBeLessThanOrEqual(3840);
      expect(colourType, file).toBe(2);
    }
    for (const shape of ["1x1", "4x3", "10x16"]) expect(fold.some((f) => f.endsWith(`-${shape}.png`)), shape).toBe(true);
  });

  it("uses no competitor app names", () => {
    expect(listing.slice(0, listing.indexOf("## Keyword plan"))).not.toMatch(/ChatGPT|Gemini|Copilot|DeepSeek|Perplexity|Grok/);
  });
});

// On 2026-12-01, Play was still showing the first feature graphic: the icon and one line of text.
describe("Play feature graphic", () => {
  const listing = "assets/play-store-listing";

  it("is a 1024x500, 24-bit PNG with no transparency", () => {
    const png = fs.readFileSync(`${listing}/feature-graphic-1024x500.png`);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1024, 500]);
    // Bit depth 8 and colour type 2 (RGB).
    expect([png[24], png[25]]).toEqual([8, 2]);
  });

  it("has alt text that fits Play's limit", () => {
    const readme = fs.readFileSync(`${listing}/README.md`, "utf8");
    const alt = /\*\*Alt text\*\*[^`]*`([^`]+)`/.exec(readme)?.[1] ?? "";
    expect(alt.length).toBeGreaterThan(0);
    expect(alt.length).toBeLessThanOrEqual(140);
    expect(alt).not.toMatch(/^(photo|image) of/i);
  });

  it("avoids words Google advises against, and features that need the internet", () => {
    const page = fs.readFileSync("marketing/video/feature.html", "utf8").split("<body>")[1]!.replace(/<[^>]+>/g, " ");
    expect(page).toContain("No signal?");
    expect(page).not.toMatch(/\b(best|top|new|free|sale|discount|download|install|weather|search)\b|#1/i);
  });

  it("uses only our own logo and shapes drawn in the page, with no outside artwork whose licence is unclear", () => {
    const html = fs.readFileSync("marketing/video/feature.html", "utf8");
    expect(html).not.toMatch(/<img\b|url\((?!#)/);
    // The font stylesheet and our white logo (assets/logo-mark.png, copied by tools/make_icons.py) are the only files.
    const outside = [...html.matchAll(/\bhref="([^"]+)"/g)].map((m) => m[1]).filter((h) => !h.startsWith("#"));
    expect(outside.filter((h) => !h.startsWith("https://fonts.googleapis.com/"))).toEqual(["feature-logo.png"]);
    expect(fs.existsSync("marketing/video/feature-logo.png")).toBe(true);
  });

  it("is made only from feature.html, so the old ones can't replace it", () => {
    const jobs = JSON.parse(fs.readFileSync("marketing/tools/stills-jobs.json", "utf8")) as { out: string; page?: string }[];
    expect(jobs.filter((j) => j.out.includes("feature-graphic")).map((j) => j.page)).toEqual(["feature.html"]);
    expect(fs.existsSync("scripts/generate-play-store-assets.ps1")).toBe(false);
  });
});
