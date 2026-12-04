import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("app text", () => {
  // Downloads keep going in the background (modules/download-keepalive on Android, a background URL
  // session on iOS), so setup, Chat's download popup and the website no longer ask people to stay.
  it.each(["app/onboarding.tsx", "src/components/DownloadOverlay.tsx", "website/settings.html"])(
    "%s doesn't ask people to keep the app open during a download",
    (path) => {
      expect(read(path)).not.toMatch(/keep (OfflineMate|the app) open/i);
    },
  );

  it("Settings ends with the Rhyme Solutions credit, linking its website", () => {
    const settings = read("app/(tabs)/settings.tsx");
    expect(settings).toContain("Built by");
    expect(settings).toContain("Rhyme Solutions");
    expect(settings).toContain('Linking.openURL("https://rhymesolutions.com/")');
  });

  it("Chat shows the gold typing dots until the reply (or, with technical details on, its thinking steps) starts", () => {
    const chat = read("app/(tabs)/chat.tsx");
    expect(chat).toMatch(/isLoading && !isWaiting && !streamingResponse && !showLiveThinking \? <TypingBubble \/>/);
  });
});
