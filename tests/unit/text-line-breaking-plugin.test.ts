import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

type Styles = {
  resources: {
    $?: Record<string, string>;
    style?: { $: { name: string }; item?: { $: Record<string, string>; _: string }[] }[];
  };
};
const plugin = require("../../plugins/with-text-line-breaking.js") as {
  setAdvanceBasedLineBreaking(styles: Styles): Styles;
};
const appJson = require("../../app.json") as { expo: { plugins: unknown[] } };

const styles = (): Styles => ({
  resources: {
    style: [
      { $: { name: "AppTheme" }, item: [{ $: { name: "colorPrimary" }, _: "@color/colorPrimary" }] },
      { $: { name: "Theme.App.SplashScreen" }, item: [] },
    ],
  },
});

// On Android 15+, "Write a short thank-you note to my neighbor" was drawn without "neighbor": React
// Native measured it as one line, but Android drew it as two (tablet emulator, 0.14.0).
describe("text line breaking on Android 15+", () => {
  it("makes drawing match React Native's measuring, and keeps the rest of the theme", () => {
    const result = plugin.setAdvanceBasedLineBreaking(styles());
    expect(result.resources.style![0].item).toEqual([
      { $: { name: "colorPrimary" }, _: "@color/colorPrimary" },
      { $: { name: "android:useBoundsForWidth", "tools:targetApi": "35" }, _: "false" },
    ]);
    expect(result.resources.style![1].item).toEqual([]);
    expect(result.resources.$!["xmlns:tools"]).toBe("http://schemas.android.com/tools");
  });

  it("adds it only once, and works on a theme with no items", () => {
    const twice = plugin.setAdvanceBasedLineBreaking(plugin.setAdvanceBasedLineBreaking(styles()));
    expect(twice.resources.style![0].item!.filter((i) => i.$.name === "android:useBoundsForWidth")).toHaveLength(1);
    const empty: Styles = { resources: { style: [{ $: { name: "AppTheme" } }] } };
    expect(plugin.setAdvanceBasedLineBreaking(empty).resources.style![0].item).toHaveLength(1);
  });

  it("fails the build if the theme is missing, rather than leaving the bug in", () => {
    expect(() => plugin.setAdvanceBasedLineBreaking({ resources: {} })).toThrow("AppTheme not found");
  });

  it("is in app.json", () => {
    expect(appJson.expo.plugins).toContain("./plugins/with-text-line-breaking");
  });

  it("is still needed with this React Native version", () => {
    // When this fails, check whether React Native has react/react-native#58280. If it does, remove the plugin.
    const view = readFileSync(
      "node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/views/text/ReactTextView.java",
      "utf8",
    );
    expect(view).not.toContain("setUseBoundsForWidth");
  });
});
