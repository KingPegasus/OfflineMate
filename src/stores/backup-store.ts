import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createSecureStorage } from "@/stores/settings-store";

/** One file the backup is kept in, picked with Android's "Save as" (a content:// URI the app can keep writing to). */
export interface BackupPlace {
  uri: string;
  /** The file's name as the user sees it, such as "OfflineMate backup.json". */
  name: string | null;
}

/**
 * The backup the user set up: what goes in it, whether it's encrypted and updated every week, and the places it's
 * kept. "Back up now" and the weekly backup write a new copy to every place. Nothing here watches the files after
 * that: a backup that fails says so when it runs. The encryption key, if any, is saved apart
 * (`backup-service.ts`), never in this store.
 */
export interface BackupSetup {
  encrypted: boolean;
  includeChats: boolean;
  includePhotos: boolean;
  /** Back up again about once a week, when the app opens. */
  weekly: boolean;
  places: BackupPlace[];
  /** The last time a copy was saved to at least one place. */
  lastBackupAt: number | null;
}

interface BackupState {
  backup: BackupSetup | null;
  setBackup: (backup: BackupSetup | null) => void;
  updateBackup: (patch: Partial<BackupSetup>) => void;
}

type OldPlace = { uri: string; name: string | null; lastSuccessAt?: number | null };
type Old = Partial<BackupSetup> & {
  uri?: string;
  name?: string | null;
  lastSuccessAt?: number | null;
  places?: OldPlace[];
};

export const useBackupStore = create<BackupState>()(
  persist(
    (set) => ({
      backup: null,
      setBackup: (backup) => set({ backup }),
      updateBackup: (patch) => set((s) => (s.backup ? { backup: { ...s.backup, ...patch } } : {})),
    }),
    {
      name: "offlinemate-backup",
      storage: createJSONStorage(() => createSecureStorage()),
      version: 4,
      // Test builds before 0.15.0's release saved other shapes; keep their file and choices.
      migrate: (persisted) => {
        const p = (persisted ?? {}) as { weekly?: Old | null; backup?: Old | null };
        const old = p.backup ?? (typeof p.weekly === "object" ? p.weekly : null);
        if (!old) return { backup: null };
        const places: OldPlace[] = old.places ?? (old.uri ? [{ uri: old.uri, name: old.name ?? null, lastSuccessAt: old.lastSuccessAt }] : []);
        if (places.length === 0) return { backup: null };
        const times = places.map((x) => x.lastSuccessAt).filter((t): t is number => typeof t === "number");
        return {
          backup: {
            encrypted: Boolean(old.encrypted),
            includeChats: old.includeChats ?? true,
            includePhotos: old.includePhotos ?? true,
            weekly: typeof old.weekly === "boolean" ? old.weekly : true,
            places: places.map(({ uri, name }) => ({ uri, name })),
            lastBackupAt: old.lastBackupAt ?? (times.length ? Math.max(...times) : null),
          },
        };
      },
      partialize: (s) => ({ backup: s.backup }),
    },
  ),
);
