import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createSecureStorage } from "@/stores/settings-store";

/**
 * Weekly backups: the file the user picked once with "Save as", and how the last backup went. The file's
 * address is a content:// URI the app keeps write permission for. The encryption key, if any, is saved apart
 * (`backup-service.ts`), never in this store.
 */
export interface WeeklyBackup {
  uri: string;
  /** What the user sees, such as "OfflineMate backup 2026-12-02.json". */
  name: string | null;
  encrypted: boolean;
  includeChats: boolean;
  includePhotos: boolean;
  lastSuccessAt: number | null;
  /** Set when the last weekly backup failed; cleared by the next one that works. */
  lastError: string | null;
}

interface BackupState {
  weekly: WeeklyBackup | null;
  setWeekly: (weekly: WeeklyBackup | null) => void;
  updateWeekly: (patch: Partial<WeeklyBackup>) => void;
}

export const useBackupStore = create<BackupState>()(
  persist(
    (set) => ({
      weekly: null,
      setWeekly: (weekly) => set({ weekly }),
      updateWeekly: (patch) => set((s) => (s.weekly ? { weekly: { ...s.weekly, ...patch } } : {})),
    }),
    {
      name: "offlinemate-backup",
      storage: createJSONStorage(() => createSecureStorage()),
      version: 1,
      partialize: (s) => ({ weekly: s.weekly }),
    },
  ),
);
