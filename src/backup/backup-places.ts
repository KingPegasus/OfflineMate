/**
 * The choices in "Where to keep it?". Each opens Android's "Save as" screen. It can't open straight on a cloud
 * service: that needs the service's root id, which differs per phone and per account (Google Drive had "1" on the
 * emulator but 3, 4 and 6 on a phone with three accounts), and only the system's file screen may read it. So each
 * cloud choice says where to tap, and the screen remembers the last place used in OfflineMate for next time.
 * - This phone opens on Downloads, whose root is the same everywhere.
 * The cloud apps are always listed. One that isn't installed says so, and tapping it opens its Play Store page.
 */
export type PlaceChoice = "drive" | "dropbox" | "onedrive" | "phone" | "other";

export interface PlaceOption {
  choice: PlaceChoice;
  label: string;
  /** Short line under the label: where to tap, or that the app isn't installed. */
  hint: string | null;
  icon: "logo-google" | "cloud-outline" | "phone-portrait-outline" | "folder-open-outline";
  initialUri: string | null;
  /** False for a cloud app that isn't on the phone: tapping opens `storePackage` in the Play Store. */
  installed: boolean;
  storePackage: string | null;
}

const CLOUD_APPS: { choice: PlaceChoice; pkg: string; label: string; initialUri: string | null; hint: string | null }[] = [
  {
    choice: "drive",
    pkg: "com.google.android.apps.docs",
    label: "Google Drive",
    initialUri: null,
    hint: "Tap ☰, then Drive for your account",
  },
  { choice: "dropbox", pkg: "com.dropbox.android", label: "Dropbox", initialUri: null, hint: "Tap ☰, then your Dropbox account" },
  { choice: "onedrive", pkg: "com.microsoft.skydrive", label: "OneDrive", initialUri: null, hint: "Sign in to OneDrive first, then tap ☰, OneDrive" },
];

const DOWNLOADS_ROOT = "content://com.android.providers.downloads.documents/root/downloads";

/** The options to show, given the packages that offer files to "Save as". */
export function placeOptions(providerPackages: string[]): PlaceOption[] {
  const installed = new Set(providerPackages);
  const clouds: PlaceOption[] = CLOUD_APPS.map((app) => {
    const has = installed.has(app.pkg);
    return {
      choice: app.choice,
      label: app.label,
      hint: has ? app.hint : "Not installed. Tap to get it",
      icon: app.choice === "drive" ? "logo-google" : "cloud-outline",
      initialUri: app.initialUri,
      installed: has,
      storePackage: app.pkg,
    };
  });
  return [
    ...clouds,
    { choice: "phone", label: "This phone", hint: "Downloads", icon: "phone-portrait-outline", initialUri: DOWNLOADS_ROOT, installed: true, storePackage: null },
    { choice: "other", label: "Somewhere else", hint: null, icon: "folder-open-outline", initialUri: null, installed: true, storePackage: null },
  ];
}
