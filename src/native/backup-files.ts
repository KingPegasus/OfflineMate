import { requireOptionalNativeModule } from "expo";

/**
 * The local backup module (`modules/backup-files`): Android's "Save as" and "Open" dialogs, reading and writing
 * the chosen file, and AES-256-GCM with a PBKDF2 key. Android only; on iOS and in tests it's missing, and
 * Settings doesn't offer backups.
 */
export interface BackupFilesNative {
  chooseSaveLocation(suggestedName: string, mimeType: string, initialUri: string | null): Promise<string | null>;
  documentProviderPackages(): string[];
  chooseBackupFile(initialUri: string | null): Promise<string | null>;
  writeText(uri: string, text: string): Promise<void>;
  readText(uri: string, maxBytes: number): Promise<string>;
  canWrite(uri: string): boolean;
  forget(uri: string): void;
  displayName(uri: string): string | null;
  randomBytes(count: number): string;
  deriveKey(password: string, saltB64: string, iterations: number): Promise<string>;
  encrypt(text: string, keyB64: string, nonceB64: string): Promise<string>;
  decrypt(dataB64: string, keyB64: string, nonceB64: string): Promise<string>;
}

export const backupFiles = requireOptionalNativeModule<BackupFilesNative>("OfflineMateBackupFiles");

export function backupsSupported(): boolean {
  return backupFiles !== null;
}

/** The decrypt error code when the password is wrong (or the file was changed). */
export const WRONG_PASSWORD = "WRONG_PASSWORD";
