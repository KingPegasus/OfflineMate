import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { getDb, isSqliteVecReady } from "@/db/database";
import { listAllNotes } from "@/db/notes-repository";
import { listAllMemories } from "@/context/long-term-memory";
import { indexNoteForRetrieval } from "@/context/context-indexer";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useBackupStore } from "@/stores/backup-store";
import { chatImageName, readChatImageBase64, writeChatImageBase64 } from "@/utils/chat-images";
import { backupFiles, WRONG_PASSWORD } from "@/native/backup-files";
import type { ChatMessage } from "@/types/assistant";
import {
  autoBackupDue,
  BACKUP_MIME,
  backupFileName,
  buildBackup,
  makeBackupKey,
  MAX_BACKUP_BYTES,
  openBackup,
  parseBackup,
  planRestore,
  summarize,
  type BackupContent,
  type BackupCrypto,
  type BackupEnvelope,
  type BackupKey,
  type BackupMessage,
  type BackupSummary,
} from "@/backup/backup-format";

const KEY_STORE = "offlinemate-backup-key";

export interface BackupOptions {
  includeChats: boolean;
  includePhotos: boolean;
}

function native() {
  if (!backupFiles) throw new Error("Backups aren't available on this phone.");
  return backupFiles;
}

const crypto = (): BackupCrypto => native();

function appVersion() {
  return Constants.expoConfig?.version ?? "unknown";
}

/** What's on the phone now, for the Save screen. */
export function currentSummary(): BackupSummary & { hasChats: boolean; hasPhotos: boolean } {
  const { conversations, messages } = useChatStore.getState();
  const photos = new Set(messages.map((m) => chatImageName(m.imageUri)).filter(Boolean)).size;
  let notes = 0;
  let memories = 0;
  try {
    notes = getDb().getFirstSync<{ n: number }>("SELECT COUNT(*) AS n FROM notes")?.n ?? 0;
    memories = getDb().getFirstSync<{ n: number }>("SELECT COUNT(*) AS n FROM conversation_memory")?.n ?? 0;
  } catch {
    // The database isn't ready; show zero rather than fail.
  }
  return { notes, memories, chats: conversations.length, photos, hasChats: conversations.length > 0, hasPhotos: photos > 0 };
}

/** Reads everything that goes in a backup. Photos that can't be read are left out, not fatal. */
export async function collectContent(options: BackupOptions): Promise<BackupContent> {
  const { conversations, messages } = useChatStore.getState();
  const settings = useSettingsStore.getState();
  const images: Record<string, string> = {};
  const outMessages: BackupMessage[] = [];
  if (options.includeChats) {
    for (const message of messages) {
      const { imageUri, ...rest } = message;
      const name = options.includePhotos ? chatImageName(imageUri) : null;
      if (name && !(name in images)) {
        try {
          images[name] = await readChatImageBase64(name);
        } catch (e) {
          console.warn("[OfflineMate] Backup: couldn't read a chat photo:", e);
        }
      }
      outMessages.push(name && name in images ? { ...rest, imageFile: name } : rest);
    }
  }
  return {
    notes: listAllNotes(),
    memories: listAllMemories(),
    conversations: options.includeChats ? conversations : [],
    messages: outMessages,
    images,
    settings: {
      webSearchEnabled: settings.webSearchEnabled,
      voiceEnabled: settings.voiceEnabled,
      showTechnicalDetails: settings.showTechnicalDetails,
    },
  };
}

export function makeKey(password: string): Promise<BackupKey> {
  return makeBackupKey(password, crypto());
}

async function backupText(options: BackupOptions, key: BackupKey | null) {
  const content = await collectContent(options);
  const text = await buildBackup(content, { createdAt: Date.now(), appVersion: appVersion() }, key, key ? crypto() : null);
  return { text, summary: summarize(content) };
}

export type SaveResult =
  | { status: "saved"; uri: string; name: string | null; summary: BackupSummary }
  | { status: "cancelled" }
  | { status: "failed"; message: string };

/** Asks where to save ("Save as"), then writes the backup there. */
export async function saveBackup(options: BackupOptions, key: BackupKey | null): Promise<SaveResult> {
  try {
    // Build it first, so a problem shows before the user picks a place, and an empty file is never left behind.
    const { text, summary } = await backupText(options, key);
    const uri = await native().chooseSaveLocation(backupFileName(new Date()), BACKUP_MIME);
    if (!uri) return { status: "cancelled" };
    await native().writeText(uri, text);
    return { status: "saved", uri, name: native().displayName(uri), summary };
  } catch (e) {
    console.warn("[OfflineMate] Backup failed:", e);
    return { status: "failed", message: "The backup couldn't be saved. Try another place, such as Downloads." };
  }
}

// ---------- Weekly backups ----------

async function loadKey(): Promise<BackupKey | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY_STORE);
    return raw ? (JSON.parse(raw) as BackupKey) : null;
  } catch {
    return null;
  }
}

/** Turns on weekly backups to a file just saved with `saveBackup`. The key stays on this phone only. */
export async function startWeekly(
  saved: { uri: string; name: string | null },
  options: BackupOptions,
  key: BackupKey | null,
): Promise<boolean> {
  if (!native().canWrite(saved.uri)) return false;
  if (key) await SecureStore.setItemAsync(KEY_STORE, JSON.stringify(key));
  else await SecureStore.deleteItemAsync(KEY_STORE);
  useBackupStore.getState().setWeekly({
    uri: saved.uri,
    name: saved.name,
    encrypted: key !== null,
    includeChats: options.includeChats,
    includePhotos: options.includePhotos,
    lastSuccessAt: Date.now(),
    lastError: null,
  });
  return true;
}

export async function stopWeekly() {
  const weekly = useBackupStore.getState().weekly;
  if (weekly) native().forget(weekly.uri);
  useBackupStore.getState().setWeekly(null);
  await SecureStore.deleteItemAsync(KEY_STORE).catch(() => {});
}

const LOST_FILE = "Couldn't save the weekly backup: the file was moved or deleted, or the app it's in was removed. Save a backup again to choose a file.";

let running: Promise<boolean> | null = null;

/** Writes a new copy to the weekly file. Returns true if it worked; the reason is saved for Settings. */
export function backUpNow(): Promise<boolean> {
  if (running) return running;
  running = (async () => {
    const store = useBackupStore.getState();
    const weekly = store.weekly;
    if (!weekly || !backupFiles) return false;
    try {
      if (!backupFiles.canWrite(weekly.uri)) {
        store.updateWeekly({ lastError: LOST_FILE });
        return false;
      }
      const key = weekly.encrypted ? await loadKey() : null;
      if (weekly.encrypted && !key) {
        store.updateWeekly({ lastError: "Couldn't save the weekly backup: its password is missing. Save a backup again to set one." });
        return false;
      }
      const { text } = await backupText(weekly, key);
      await backupFiles.writeText(weekly.uri, text);
      store.updateWeekly({ lastSuccessAt: Date.now(), lastError: null });
      return true;
    } catch (e) {
      console.warn("[OfflineMate] Weekly backup failed:", e);
      store.updateWeekly({ lastError: LOST_FILE });
      return false;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Called when the app opens or comes back: backs up if a week has passed. */
export async function runWeeklyBackupIfDue(now = Date.now()) {
  const weekly = useBackupStore.getState().weekly;
  if (!weekly || !autoBackupDue(weekly.lastSuccessAt, now)) return;
  // Saved chats load asynchronously: backing up before then would replace the file with a copy without them.
  if (weekly.includeChats && !useChatStore.persist.hasHydrated()) return;
  await backUpNow();
}

// ---------- Restore ----------

export type PickResult =
  | { status: "picked"; envelope: BackupEnvelope; name: string | null }
  | { status: "cancelled" }
  | { status: "failed"; message: string };

const NOT_BACKUP = "This file isn't an OfflineMate backup. Choose a file saved with “Save a backup”.";

export async function pickBackup(): Promise<PickResult> {
  try {
    const uri = await native().chooseBackupFile();
    if (!uri) return { status: "cancelled" };
    let text: string;
    try {
      text = await native().readText(uri, MAX_BACKUP_BYTES);
    } catch {
      return { status: "failed", message: "That file couldn't be opened. If it's in Google Drive, check you're online, then try again." };
    }
    const parsed = parseBackup(text);
    if (!parsed.ok) {
      const message =
        parsed.reason === "newer"
          ? "This backup was made by a newer version of OfflineMate. Update the app, then try again."
          : parsed.reason === "damaged"
            ? "This backup is damaged and can't be restored."
            : NOT_BACKUP;
      return { status: "failed", message };
    }
    return { status: "picked", envelope: parsed.envelope, name: native().displayName(uri) };
  } catch (e) {
    console.warn("[OfflineMate] Opening a backup failed:", e);
    return { status: "failed", message: "That file couldn't be opened." };
  }
}

export function unlockBackup(envelope: BackupEnvelope, password: string | null) {
  return openBackup(envelope, password, envelope.encryption ? crypto() : null, (error) =>
    Boolean(error && typeof error === "object" && (error as { code?: string }).code === WRONG_PASSWORD),
  );
}

function clearNotesAndMemories() {
  const db = getDb();
  db.withTransactionSync(() => {
    db.runSync("DELETE FROM notes");
    db.runSync("DELETE FROM conversation_memory");
    db.runSync("DELETE FROM vectors WHERE source_type = 'note'");
    if (isSqliteVecReady()) {
      try {
        db.runSync("DELETE FROM vectors_idx WHERE source_type = 'note'");
      } catch {
        // The fallback table above is what's used then.
      }
    }
  });
}

export interface RestoreResult {
  added: BackupSummary;
  /** "Keep chats after closing the app" was off and has been turned on, so restored chats stay. */
  turnedOnKeepChats: boolean;
}

/**
 * Restores a backup. "add" keeps what's here and skips anything with the same id; "replace" deletes notes,
 * memories and chats first. Settings are only restored with "replace".
 */
export async function restoreBackup(content: BackupContent, mode: "add" | "replace"): Promise<RestoreResult> {
  const db = getDb();
  const chats = useChatStore.getState();
  if (mode === "replace") {
    clearNotesAndMemories();
    chats.clearAllConversations();
  }
  const existing = {
    noteIds: new Set(db.getAllSync<{ id: string }>("SELECT id FROM notes").map((r) => r.id)),
    memoryIds: new Set(db.getAllSync<{ id: string }>("SELECT id FROM conversation_memory").map((r) => r.id)),
    conversationIds: new Set(useChatStore.getState().conversations.map((c) => c.id)),
  };
  const plan = planRestore(content, mode, existing);

  db.withTransactionSync(() => {
    for (const n of plan.notes) {
      db.runSync("INSERT OR IGNORE INTO notes (id, title, content, created_at) VALUES (?, ?, ?, ?)", [
        n.id,
        n.title,
        n.content,
        n.created_at,
      ]);
    }
    for (const m of plan.memories) {
      db.runSync("INSERT OR IGNORE INTO conversation_memory (id, content, created_at) VALUES (?, ?, ?)", [
        m.id,
        m.content,
        m.created_at,
      ]);
    }
  });
  // Search finds notes by meaning; indexing runs in the background, like for a new note.
  for (const n of plan.notes) indexNoteForRetrieval(n.id, n.title, n.content);

  const paths: Record<string, string> = {};
  for (const [name, data] of Object.entries(plan.images)) {
    try {
      paths[name] = await writeChatImageBase64(name, data);
    } catch (e) {
      console.warn("[OfflineMate] Restore: couldn't save a chat photo:", e);
    }
  }
  const messages: ChatMessage[] = plan.messages.map(({ imageFile, ...m }) =>
    imageFile && paths[imageFile] ? { ...m, imageUri: paths[imageFile] } : m,
  );

  const settings = useSettingsStore.getState();
  let turnedOnKeepChats = false;
  if (plan.conversations.length > 0) {
    if (!settings.persistChatHistory) {
      settings.setPersistChatHistory(true);
      turnedOnKeepChats = true;
    }
    useChatStore.getState().addConversations(plan.conversations, messages);
  }
  if (mode === "replace") {
    const s = plan.settings;
    if (s.webSearchEnabled !== undefined) settings.setWebSearchEnabled(s.webSearchEnabled);
    if (s.voiceEnabled !== undefined) settings.setVoiceEnabled(s.voiceEnabled);
    if (s.showTechnicalDetails !== undefined) settings.setShowTechnicalDetails(s.showTechnicalDetails);
  }
  return { added: summarize({ ...plan, images: Object.fromEntries(Object.keys(paths).map((k) => [k, ""])) }), turnedOnKeepChats };
}
