import { expect, it } from "vitest";
import { placeOptions } from "@/backup/backup-places";

it("always lists the cloud apps, marking ones that aren't installed", () => {
  const none = placeOptions([]);
  expect(none.map((o) => o.label)).toEqual(["Google Drive", "Dropbox", "OneDrive", "This phone", "Somewhere else"]);
  expect(none.filter((o) => !o.installed).map((o) => [o.label, o.storePackage, o.hint])).toEqual([
    ["Google Drive", "com.google.android.apps.docs", "Not installed. Tap to get it"],
    ["Dropbox", "com.dropbox.android", "Not installed. Tap to get it"],
    ["OneDrive", "com.microsoft.skydrive", "Not installed. Tap to get it"],
  ]);
  const all = placeOptions(["com.android.providers.downloads", "com.dropbox.android", "com.google.android.apps.docs", "com.microsoft.skydrive"]);
  expect(all.map((o) => o.label)).toEqual(["Google Drive", "Dropbox", "OneDrive", "This phone", "Somewhere else"]);
});

it("opens Downloads directly; each cloud app says where to tap, since its root differs per phone", () => {
  const byLabel = Object.fromEntries(
    placeOptions(["com.google.android.apps.docs", "com.dropbox.android", "com.microsoft.skydrive"]).map((o) => [o.label, o]),
  );
  expect(byLabel["This phone"]!.initialUri).toMatch(/downloads\.documents\/root\/downloads$/);
  expect(byLabel["Google Drive"]).toMatchObject({ initialUri: null, hint: "Tap ☰, then Drive for your account" });
  expect(byLabel["Dropbox"]).toMatchObject({ initialUri: null, hint: "Tap ☰, then your Dropbox account" });
  expect(byLabel["OneDrive"]).toMatchObject({ initialUri: null, hint: "Sign in to OneDrive first, then tap ☰, OneDrive" });
  expect(byLabel["Somewhere else"]!.initialUri).toBeNull();
});
