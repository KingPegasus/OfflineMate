import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

type Manifest = { manifest: { application?: { $?: Record<string, string> }[] } };
const plugin = require("../../plugins/with-large-heap.js") as { setLargeHeap(m: Manifest): Manifest };
const appJson = require("../../app.json") as { expo: { plugins: unknown[] } };

// An encrypted backup with six 3 MB chat photos ran out of Java memory (0.15.0, Pixel emulator).
describe("large Java heap for backups", () => {
  it("turns on largeHeap and keeps the application's other attributes", () => {
    const result = plugin.setLargeHeap({ manifest: { application: [{ $: { "android:name": ".MainApplication" } }] } });
    expect(result.manifest.application![0].$).toEqual({ "android:name": ".MainApplication", "android:largeHeap": "true" });
  });

  it("is in app.json", () => {
    expect(appJson.expo.plugins).toContain("./plugins/with-large-heap");
  });
});
