import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

type BuildProperties = { android?: { buildArchs?: string[] }; ios?: { deploymentTarget?: string } };

// ExecuTorch, which runs the AI models, has files only for these two. On 32-bit Android the app could be
// installed, but its AI couldn't run.
describe("Android builds", () => {
  const app = JSON.parse(read("app.json")) as { expo: { plugins: (string | [string, BuildProperties])[] } };
  const options = app.expo.plugins.filter((p) => Array.isArray(p) && p[0] === "expo-build-properties");

  it("include only 64-bit ARM phones, and Intel Chromebooks and emulators", () => {
    expect(options).toHaveLength(1);
    const [, properties] = options[0] as [string, BuildProperties];
    expect([...(properties.android?.buildArchs ?? [])].sort()).toEqual(["arm64-v8a", "x86_64"]);
  });

  it("keep the iOS setting", () => {
    const [, properties] = options[0] as [string, BuildProperties];
    expect(properties.ios?.deploymentTarget).toBe("17.0");
  });

  // Still needed: an unsupported version can be installed another way, and ExecuTorch can fail to load on
  // a 64-bit phone. tests/unit/unsupported-phone.test.ts covers what each check does.
  it.each([
    ["app/_layout.tsx", "setAiModelsSupported("],
    ["app/(tabs)/chat.tsx", "<UnsupportedPhoneNotice"],
    ["src/ai/llm-engine.ts", "assertAiModelsSupported()"],
    ["src/ai/model-manager.ts", "assertAiModelsSupported()"],
    ["src/context/embeddings.ts", "AiModelsSupported"],
  ])("still check that the phone can run the AI: %s", (file, check) => {
    expect(read(file).toLowerCase()).toContain(check.toLowerCase());
  });
});
