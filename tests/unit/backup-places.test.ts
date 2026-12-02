import { expect, it } from "vitest";
import { PLACE_OPTIONS } from "@/backup/backup-places";

it("offers one Cloud choice for every cloud app, and This phone, which opens on Downloads", () => {
  expect(PLACE_OPTIONS.map((o) => o.label)).toEqual(["Cloud", "This phone"]);
  const [cloud, phone] = PLACE_OPTIONS;
  expect(cloud).toMatchObject({ initialUri: null, hint: "Google Drive, Dropbox, OneDrive… Tap ☰, then your account" });
  expect(phone!.initialUri).toMatch(/downloads\.documents\/root\/downloads$/);
});
