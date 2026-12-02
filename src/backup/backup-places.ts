/**
 * The choices in "Where to keep it?". Both open Android's "Save as" screen:
 * - Cloud covers Google Drive, Dropbox, OneDrive and any other app that offers files there. They're all reached the
 *   same way (tap ☰, then the account), so they're one choice. The app can't open the screen straight on one: that
 *   needs the service's root id, which differs per phone and per account (Google Drive was "1" on an emulator but
 *   3, 4 and 6 on a phone with three accounts), and only the system's file screen may read it. The screen remembers
 *   the last place used in OfflineMate, so next time it opens there.
 * - This phone opens on Downloads, whose root is the same everywhere.
 */
export type PlaceChoice = "cloud" | "phone";

export interface PlaceOption {
  choice: PlaceChoice;
  label: string;
  hint: string;
  icon: "cloud-outline" | "phone-portrait-outline";
  initialUri: string | null;
}

const DOWNLOADS_ROOT = "content://com.android.providers.downloads.documents/root/downloads";

export const PLACE_OPTIONS: PlaceOption[] = [
  {
    choice: "cloud",
    label: "Cloud",
    hint: "Google Drive, Dropbox, OneDrive… Tap ☰, then your account",
    icon: "cloud-outline",
    initialUri: null,
  },
  { choice: "phone", label: "This phone", hint: "Downloads", icon: "phone-portrait-outline", initialUri: DOWNLOADS_ROOT },
];
