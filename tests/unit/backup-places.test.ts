import { expect, it } from "vitest";
import { placeOptions } from "@/backup/backup-places";

it("offers only the cloud apps that are installed, then the phone and anywhere else", () => {
  expect(placeOptions([]).map((o) => o.label)).toEqual(["This phone", "Somewhere else"]);
  const all = placeOptions(["com.android.providers.downloads", "com.dropbox.android", "com.google.android.apps.docs", "com.microsoft.skydrive"]);
  expect(all.map((o) => o.label)).toEqual(["Google Drive", "Dropbox", "OneDrive", "This phone", "Somewhere else"]);
});

it("opens Google Drive and Downloads directly; Dropbox and OneDrive say where to tap", () => {
  const byLabel = Object.fromEntries(
    placeOptions(["com.google.android.apps.docs", "com.dropbox.android", "com.microsoft.skydrive"]).map((o) => [o.label, o]),
  );
  expect(byLabel["Google Drive"]!.initialUri).toBe("content://com.google.android.apps.docs.storage/root/1");
  expect(byLabel["This phone"]!.initialUri).toMatch(/downloads\.documents\/root\/downloads$/);
  expect(byLabel["Dropbox"]).toMatchObject({ initialUri: null, hint: "Tap ☰, then Dropbox" });
  expect(byLabel["OneDrive"]).toMatchObject({ initialUri: null, hint: "Tap ☰, then OneDrive" });
  expect(byLabel["Somewhere else"]!.initialUri).toBeNull();
});
