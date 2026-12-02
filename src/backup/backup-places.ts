/**
 * The choices in "Where to keep it?". Each opens Android's "Save as" screen, starting where it can:
 * - Google Drive opens on Drive (its first account's root, "1"; checked on Android 16 with Drive 2.25).
 * - Dropbox and OneDrive don't share their root's id, so the screen opens as usual and the choice says where to tap.
 * - This phone opens on Downloads.
 * - Somewhere else opens the screen as usual.
 * Cloud apps are offered only when they're installed.
 */
export type PlaceChoice = "drive" | "dropbox" | "onedrive" | "phone" | "other";

export interface PlaceOption {
  choice: PlaceChoice;
  label: string;
  /** Short line under the label; for Dropbox and OneDrive, where to tap. */
  hint: string | null;
  icon: "logo-google" | "cloud-outline" | "phone-portrait-outline" | "folder-open-outline";
  initialUri: string | null;
}

const CLOUD_APPS: { choice: PlaceChoice; pkg: string; label: string; initialUri: string | null; hint: string | null }[] = [
  {
    choice: "drive",
    pkg: "com.google.android.apps.docs",
    label: "Google Drive",
    initialUri: "content://com.google.android.apps.docs.storage/root/1",
    hint: null,
  },
  { choice: "dropbox", pkg: "com.dropbox.android", label: "Dropbox", initialUri: null, hint: "Tap ☰, then Dropbox" },
  { choice: "onedrive", pkg: "com.microsoft.skydrive", label: "OneDrive", initialUri: null, hint: "Tap ☰, then OneDrive" },
];

const DOWNLOADS_ROOT = "content://com.android.providers.downloads.documents/root/downloads";

/** The options to show, given the packages that offer files to "Save as". */
export function placeOptions(providerPackages: string[]): PlaceOption[] {
  const installed = new Set(providerPackages);
  const clouds: PlaceOption[] = CLOUD_APPS.filter((app) => installed.has(app.pkg)).map((app) => ({
    choice: app.choice,
    label: app.label,
    hint: app.hint,
    icon: app.choice === "drive" ? "logo-google" : "cloud-outline",
    initialUri: app.initialUri,
  }));
  return [
    ...clouds,
    { choice: "phone", label: "This phone", hint: "Downloads", icon: "phone-portrait-outline", initialUri: DOWNLOADS_ROOT },
    { choice: "other", label: "Somewhere else", hint: null, icon: "folder-open-outline", initialUri: null },
  ];
}
