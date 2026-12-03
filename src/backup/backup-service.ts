import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { getDb, isSqliteVecReady } from "@/db/database";
import { listAllNotes } from "@/db/notes-repository";
import { listAllMemories, removeDuplicateMemories } from "@/context/long-term-memory";
import { indexNoteForRetrieval } from "@/context/context-indexer";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useBackupStore } from "@/stores/backup-store";
import { chatImageName, readChatImageBase64, writeChatImageBase64 } from "@/utils/chat-images";
import { backupFiles, WRONG_PASSWORD } from "@/native/backup-files";
import type { ChatMessage } from "@/types/assistant";
import {
  autoBackupDue,
  BACKUP_FILE_NAME,
  BACKUP_MIME,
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
export async function saveBackup(options: BackupOptions, key: BackupKey | null, initialUri: string | null = null): Promise<SaveResult> {
  try {
    // Build it first, so a problem shows before the user picks a place, and an empty file is never left behind.
    const { text, summary } = await backupText(options, key);
    const uri = await native().chooseSaveLocation(BACKUP_FILE_NAME, BACKUP_MIME, initialUri);
    if (!uri) return { status: "cancelled" };
    await native().writeText(uri, text);
    return { status: "saved", uri, name: native().displayName(uri), summary };
  } catch (e) {
    console.warn("[OfflineMate] Backup failed:", e);
    return { status: "failed", message: "The backup couldn't be saved. Try another place, such as Downloads." };
  }
}

// ---------- The backup the user set up ----------

/** The key saved for the current backup, to keep its password when other settings change. */
export function savedKey(): Promise<BackupKey | null> {
  return loadKey();
}

async function loadKey(): Promise<BackupKey | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY_STORE);
    return raw ? (JSON.parse(raw) as BackupKey) : null;
  } catch {
    return null;
  }
}

async function saveKey(key: BackupKey | null) {
  if (key) await SecureStore.setItemAsync(KEY_STORE, JSON.stringify(key));
  else await SecureStore.deleteItemAsync(KEY_STORE);
}

/** Where a place is, from the app that holds the file: "Google Drive", "Downloads", or null if unknown. */
export function placeLabel(uri: string): string | null {
  const authority = /^content:\/\/([^/]+)/.exec(uri)?.[1] ?? "";
  if (authority.startsWith("com.google.android.apps.docs")) return "Google Drive";
  if (authority === "com.android.providers.downloads.documents") return "Downloads";
  if (authority === "com.android.externalstorage.documents") return "Phone storage";
  if (authority.includes("onedrive")) return "OneDrive";
  if (authority.includes("dropbox")) return "Dropbox";
  return null;
}

/** "Google Drive", or the file's name when the app isn't known. */
export function placeName(place: { uri: string; name: string | null }): string {
  return placeLabel(place.uri) ?? place.name ?? "Backup file";
}

/**
 * Sets up backup with its first place, a file just saved with `saveBackup`. Replaces any earlier setup. The key
 * stays on this phone only. Returns false when the app the file is in won't let OfflineMate write to it again.
 */
export async function setUpBackup(
  saved: { uri: string; name: string | null },
  options: BackupOptions,
  key: BackupKey | null,
  weekly: boolean,
): Promise<boolean> {
  if (!native().canWrite(saved.uri)) return false;
  for (const old of useBackupStore.getState().backup?.places ?? []) {
    if (old.uri !== saved.uri) native().forget(old.uri);
  }
  await saveKey(key);
  useBackupStore.getState().setBackup({
    encrypted: key !== null,
    includeChats: options.includeChats,
    includePhotos: options.includePhotos,
    weekly,
    places: [{ uri: saved.uri, name: saved.name }],
    lastBackupAt: Date.now(),
  });
  return true;
}

export type AddPlaceResult = "added" | "cancelled" | "failed" | "not-kept";

/** Adds another place: "Save as", then a copy is saved there with the current settings and password. */
export async function addPlace(initialUri: string | null = null): Promise<AddPlaceResult> {
  const backup = useBackupStore.getState().backup;
  if (!backup) return "failed";
  const key = backup.encrypted ? await loadKey() : null;
  if (backup.encrypted && !key) return "failed";
  const result = await saveBackup(backup, key, initialUri);
  if (result.status !== "saved") return result.status;
  if (!native().canWrite(result.uri)) return "not-kept";
  const store = useBackupStore.getState();
  const current = store.backup;
  if (!current) return "failed";
  store.updateBackup({
    places: [...current.places.filter((p) => p.uri !== result.uri), { uri: result.uri, name: result.name }],
    lastBackupAt: Date.now(),
  });
  return "added";
}

/** Stops backing up to one place. The file stays where it is. The last place goes with `turnOffBackup`. */
export function removePlace(uri: string) {
  const store = useBackupStore.getState();
  if (!store.backup || store.backup.places.length <= 1) return;
  native().forget(uri);
  store.updateBackup({ places: store.backup.places.filter((p) => p.uri !== uri) });
}

/** Saves new settings without backing up. `key` undefined keeps the current password; null removes it. */
export async function applySettings(options: BackupOptions & { weekly: boolean }, key: BackupKey | null | undefined): Promise<boolean> {
  const store = useBackupStore.getState();
  if (!store.backup) return false;
  if (key !== undefined) await saveKey(key);
  store.updateBackup({
    encrypted: key === undefined ? store.backup.encrypted : key !== null,
    includeChats: options.includeChats,
    includePhotos: options.includePhotos,
    weekly: options.weekly,
  });
  return true;
}

/** Saves new settings and backs up to every place straight away. */
export async function changeBackup(
  options: BackupOptions & { weekly: boolean },
  key: BackupKey | null | undefined,
): Promise<BackupRun> {
  if (!(await applySettings(options, key))) return { saved: [], failed: [], missingPassword: false };
  // Fresh: a backup already running read the old password or settings, so its copy mustn't stand for this one.
  return backUpNow({ fresh: true });
}

/** Stops backing up everywhere. The files stay where they are; the app forgets them and the saved key. */
export async function turnOffBackup() {
  for (const p of useBackupStore.getState().backup?.places ?? []) native().forget(p.uri);
  useBackupStore.getState().setBackup(null);
  await SecureStore.deleteItemAsync(KEY_STORE).catch(() => {});
}

/** How a backup went, for the message after "Back up now": which places got a copy and which didn't. */
export interface BackupRun {
  saved: string[];
  failed: string[];
  /** The password's key is missing from this phone, so nothing was saved (rather than saving it unencrypted). */
  missingPassword: boolean;
  /** The backup was too big for the memory free now (usually many chat photos), so nothing more was saved. */
  tooBig?: boolean;
  /** Saved chats were still loading, so nothing was saved (rather than replacing the files with no chats). */
  chatsNotLoaded?: boolean;
}

/** Android's OutOfMemoryError, as it reaches JavaScript from a native call. */
export function isOutOfMemory(e: unknown): boolean {
  if ((e as { code?: string } | null)?.code === "TOO_BIG_FOR_MEMORY") return true;
  return /OutOfMemoryError|out of memory/i.test(e instanceof Error ? `${e.message} ${String((e as { cause?: unknown }).cause ?? "")}` : String(e));
}

/** What to tell the user when "Back up now" or saving settings didn't save everywhere. */
export function backupProblem(run: BackupRun): string | null {
  if (run.missingPassword) return "Set the backup password again in Backup settings.";
  if (run.chatsNotLoaded) return "Your chats were still loading. Try again in a moment.";
  if (run.tooBig) return "The backup is too big for the memory free now. Close other apps and try again, or turn off Photos in chats in Backup settings.";
  if (run.failed.length > 0) return "The file may have been moved or deleted. In Backup settings, remove that place and add it again.";
  return null;
}

let running: Promise<BackupRun> | null = null;

/** Saved chats load asynchronously. Waits for them (up to `ms`), so a backup never replaces the files with no chats. */
function chatsLoaded(ms = 10_000): Promise<boolean> {
  if (useChatStore.persist.hasHydrated()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      unsubscribe();
      resolve(useChatStore.persist.hasHydrated());
    }, ms);
    const unsubscribe = useChatStore.persist.onFinishHydration(() => {
      clearTimeout(timer);
      unsubscribe();
      resolve(true);
    });
  });
}

/**
 * Writes a new copy to every place. The result is returned, not kept: nothing watches the files afterwards. A second
 * call while one runs gets that one's result, unless `fresh` (the settings just changed): then it waits for it to end
 * and backs up again with the new settings.
 */
export function backUpNow(options: { fresh?: boolean } = {}): Promise<BackupRun> {
  if (running) return options.fresh ? running.catch(() => undefined).then(() => backUpNow(options)) : running;
  const mine = (async (): Promise<BackupRun> => {
    const store = useBackupStore.getState();
    const backup = store.backup;
    const run: BackupRun = { saved: [], failed: [], missingPassword: false };
    if (!backup || !backupFiles) return run;
    const key = backup.encrypted ? await loadKey() : null;
    if (backup.encrypted && !key) return { ...run, failed: backup.places.map(placeName), missingPassword: true };
    if (backup.includeChats && !(await chatsLoaded())) {
      return { ...run, failed: backup.places.map(placeName), chatsNotLoaded: true };
    }
    let text: string;
    try {
      text = (await backupText(backup, key)).text;
    } catch (e) {
      console.warn("[OfflineMate] Backup couldn't be made:", e);
      return { ...run, failed: backup.places.map(placeName), tooBig: isOutOfMemory(e) };
    }
    for (const place of backup.places) {
      // Writing copies the whole text again; once that ran out of memory, the other places would too.
      if (run.tooBig) {
        run.failed.push(placeName(place));
        continue;
      }
      try {
        await backupFiles.writeText(place.uri, text);
        run.saved.push(placeName(place));
      } catch (e) {
        console.warn("[OfflineMate] Backup to one place failed:", e);
        run.failed.push(placeName(place));
        if (isOutOfMemory(e)) run.tooBig = true;
      }
    }
    if (run.saved.length > 0) store.updateBackup({ lastBackupAt: Date.now() });
    return run;
  })();
  running = mine;
  // Cleared on the promise, not inside it: when it returns before its first await, a `finally` inside would run
  // before `running` is set, and every later backup would get this finished one back.
  void mine.finally(() => {
    if (running === mine) running = null;
  });
  return mine;
}

/** Called when the app opens or comes back: backs up if weekly backups are on and a week has passed. */
export async function runWeeklyBackupIfDue(now = Date.now()) {
  const backup = useBackupStore.getState().backup;
  if (!backup?.weekly || !autoBackupDue(backup.lastBackupAt, now)) return;
  await backUpNow();
}

// ---------- Restore ----------

export type PickResult =
  | { status: "picked"; envelope: BackupEnvelope; name: string | null }
  | { status: "cancelled" }
  | { status: "failed"; message: string };

const NOT_BACKUP = "This file isn't an OfflineMate backup. Choose the file OfflineMate backed up to, such as “OfflineMate backup.json”.";

export async function pickBackup(): Promise<PickResult> {
  try {
    const uri = await native().chooseBackupFile(null);
    if (!uri) return { status: "cancelled" };
    let text: string;
    try {
      text = await native().readText(uri, MAX_BACKUP_BYTES);
    } catch (e) {
      if ((e as { code?: string })?.code === "TOO_BIG_FOR_MEMORY") {
        return { status: "failed", message: "This backup is too big to open with the memory free now. Close other apps, then try again." };
      }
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
  return openBackup(
    envelope,
    password,
    envelope.encryption ? crypto() : null,
    (error) => Boolean(error && typeof error === "object" && (error as { code?: string }).code === WRONG_PASSWORD),
    isOutOfMemory,
  );
}

/** Run inside the restore's transaction, so a failed restore keeps the old notes and memories. */
function deleteNotesAndMemories(db: ReturnType<typeof getDb>) {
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
}

/** A restore that failed. `changed`: false when nothing on the phone was changed (the database step failed). */
export class RestoreError extends Error {
  constructor(
    readonly changed: boolean,
    readonly cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = "RestoreError";
  }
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
  const replace = mode === "replace";
  // "replace" deletes everything here first, so nothing here counts as already there.
  const existing = replace
    ? { noteIds: new Set<string>(), memoryIds: new Set<string>(), conversationIds: new Set<string>() }
    : {
        noteIds: new Set(db.getAllSync<{ id: string }>("SELECT id FROM notes").map((r) => r.id)),
        memoryIds: new Set(db.getAllSync<{ id: string }>("SELECT id FROM conversation_memory").map((r) => r.id)),
        conversationIds: new Set(useChatStore.getState().conversations.map((c) => c.id)),
      };
  const plan = planRestore(content, mode, existing);
  // Memories are kept once per text (see removeDuplicateMemories), so count only text that's new to this phone. The
  // same spaces and letters as SQLite's trim() and lower() there: only ASCII.
  const norm = (t: string) => t.replace(/^ +| +$/g, "").replace(/[A-Z]/g, (c) => c.toLowerCase());
  const knownMemories = replace
    ? new Set<string>()
    : new Set(db.getAllSync<{ content: string }>("SELECT content FROM conversation_memory").map((r) => norm(r.content)));
  const newMemories = new Set(plan.memories.map((m) => norm(m.content)).filter((t) => !knownMemories.has(t))).size;

  try {
    // One transaction: if adding fails, "replace" hasn't deleted anything either.
    db.withTransactionSync(() => {
      if (replace) deleteNotesAndMemories(db);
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
  } catch (e) {
    throw new RestoreError(false, e);
  }
  try {
    // A memory said again on this phone has a different id from the one in the backup: keep one of each.
    try {
      removeDuplicateMemories();
    } catch {
      // Not fatal: the extra copy can be deleted in Notes → Memories.
    }
    // Search finds notes by meaning; indexing runs in the background, like for a new note.
    for (const n of plan.notes) indexNoteForRetrieval(n.id, n.title, n.content);
    // Wait for the old photos to go: a restored photo can have the same name, and deleting it late would lose it.
    if (replace) await chats.clearAllConversations();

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
    const added = summarize({ ...plan, images: Object.fromEntries(Object.keys(paths).map((k) => [k, ""])) });
    return { added: { ...added, memories: newMemories }, turnedOnKeepChats };
  } catch (e) {
    // Notes and memories are in by now; chats or photos may not be.
    throw new RestoreError(true, e);
  }
}
