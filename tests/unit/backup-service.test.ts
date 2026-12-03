import { createCipheriv, createDecipheriv, pbkdf2Sync, randomBytes } from "node:crypto";

vi.mock("expo-constants", () => ({ default: { expoConfig: { version: "0.15.0" } } }));

// An in-memory notes / memories database: enough SQL for the backup service.
const db = vi.hoisted(() => ({
  notes: [] as { id: string; title: string; content: string; created_at: number }[],
  memories: [] as { id: string; content: string; created_at: number }[],
  deletedNoteVectors: 0,
  /** Inserts fail, like SQLite with a full disk. */
  failInserts: false,
}));
vi.mock("@/db/database", () => ({
  isSqliteVecReady: () => false,
  getDb: () => ({
    // Rolls back on an error, like SQLite.
    withTransactionSync: (fn: () => void) => {
      const before = { notes: [...db.notes], memories: [...db.memories] };
      try {
        fn();
      } catch (e) {
        db.notes = before.notes;
        db.memories = before.memories;
        throw e;
      }
    },
    runSync: (sql: string, p: unknown[] = []) => {
      if (db.failInserts && sql.startsWith("INSERT")) throw new Error("Error code 13: database or disk is full");
      if (sql.startsWith("INSERT OR IGNORE INTO notes")) {
        if (!db.notes.some((n) => n.id === p[0])) db.notes.push({ id: String(p[0]), title: String(p[1]), content: String(p[2]), created_at: Number(p[3]) });
      } else if (sql.startsWith("INSERT OR IGNORE INTO conversation_memory")) {
        if (!db.memories.some((m) => m.id === p[0])) db.memories.push({ id: String(p[0]), content: String(p[1]), created_at: Number(p[2]) });
      } else if (sql === "DELETE FROM notes") db.notes = [];
      else if (sql === "DELETE FROM conversation_memory") db.memories = [];
      else if (sql.startsWith("DELETE FROM vectors")) db.deletedNoteVectors++;
      else if (sql.startsWith("DELETE FROM conversation_memory WHERE EXISTS")) return { changes: 0, lastInsertRowId: 0 };
      return { changes: 1, lastInsertRowId: 0 };
    },
    getAllSync: (sql: string) => {
      if (sql.includes("FROM notes")) return [...db.notes].sort((a, b) => a.created_at - b.created_at);
      if (sql.includes("FROM conversation_memory")) return [...db.memories].sort((a, b) => a.created_at - b.created_at);
      return [];
    },
    getFirstSync: (sql: string) => ({ n: sql.includes("notes") ? db.notes.length : db.memories.length }),
  }),
}));
const indexed = vi.hoisted(() => [] as string[]);
vi.mock("@/context/context-indexer", () => ({ indexNoteForRetrieval: (id: string) => indexed.push(id) }));

// Chat photos live in a fake folder.
const photos = vi.hoisted(() => new Map<string, string>());
vi.mock("@/utils/chat-images", () => ({
  chatImageName: (uri?: string) => (uri?.startsWith("file:///docs/chat-images/") ? uri.slice("file:///docs/chat-images/".length) : null),
  readChatImageBase64: async (name: string) => {
    const data = photos.get(name);
    if (data === undefined) throw new Error("missing");
    return data;
  },
  // Like the real ones: an existing photo isn't written again, and deleting finishes a little later.
  writeChatImageBase64: async (name: string, data: string) => {
    if (!photos.has(name)) photos.set(name, data);
    return `file:///docs/chat-images/${name}`;
  },
  deleteChatImages: async (uris: (string | undefined)[]) => {
    await new Promise((r) => setTimeout(r, 5));
    for (const uri of uris) if (uri) photos.delete(uri.slice("file:///docs/chat-images/".length));
  },
  pruneUnreferencedChatImages: async () => 0,
}));

// The native module: "Save as" writes to an in-memory file; crypto is Node's, in Java's AES-GCM layout.
const files = vi.hoisted(() => ({ store: new Map<string, string>(), writable: new Set<string>(), next: "content://docs/backup-1" as string | null }));
vi.mock("@/native/backup-files", () => ({
  WRONG_PASSWORD: "WRONG_PASSWORD",
  backupsSupported: () => true,
  backupFiles: {
    chooseSaveLocation: async () => {
      if (files.next) files.writable.add(files.next);
      return files.next;
    },
    chooseBackupFile: async () => files.next,
    writeText: async (uri: string, text: string) => {
      if (!files.writable.has(uri)) throw new Error("no permission");
      files.store.set(uri, text);
    },
    readText: async (uri: string) => files.store.get(uri) ?? "",
    canWrite: (uri: string) => files.writable.has(uri),
    forget: (uri: string) => files.writable.delete(uri),
    displayName: () => "OfflineMate backup.json",
    randomBytes: (n: number) => randomBytes(n).toString("base64"),
    deriveKey: async (pw: string, salt: string, n: number) =>
      pbkdf2Sync(pw, Buffer.from(salt, "base64"), Math.min(n, 1000), 32, "sha256").toString("base64"),
    encrypt: async (text: string, key: string, nonce: string) => {
      const c = createCipheriv("aes-256-gcm", Buffer.from(key, "base64"), Buffer.from(nonce, "base64"));
      return Buffer.concat([c.update(text, "utf8"), c.final(), c.getAuthTag()]).toString("base64");
    },
    decrypt: async (data: string, key: string, nonce: string) => {
      const all = Buffer.from(data, "base64");
      const d = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64"), Buffer.from(nonce, "base64"));
      d.setAuthTag(all.subarray(all.length - 16));
      try {
        return Buffer.concat([d.update(all.subarray(0, all.length - 16)), d.final()]).toString("utf8");
      } catch {
        throw Object.assign(new Error("bad"), { code: "WRONG_PASSWORD" });
      }
    },
  },
}));

import {
  addPlace,
  backupProblem,
  backUpNow,
  changeBackup,
  makeKey,
  pickBackup,
  placeLabel,
  removePlace,
  restoreBackup,
  RestoreError,
  runWeeklyBackupIfDue,
  saveBackup,
  setUpBackup,
  turnOffBackup,
  unlockBackup,
} from "@/backup/backup-service";
import { WEEK_MS } from "@/backup/backup-format";
import { backupFiles } from "@/native/backup-files";
import { useBackupStore } from "@/stores/backup-store";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";

function seed() {
  db.notes = [
    { id: "note-1", title: "Car", content: "Book the car service", created_at: 1 },
    { id: "note-2", title: "Wi-Fi", content: "lake-house-5G", created_at: 2 },
  ];
  db.memories = [{ id: "mem-1", content: "my locker code is 42", created_at: 3 }];
  photos.clear();
  photos.set("img-1-a.jpg", "/9j/PHOTO");
  useChatStore.getState().clearAllConversations();
  useChatStore.getState().addConversations(
    [{ id: "conv-1", title: "Trip", createdAt: 4, updatedAt: 5 }],
    [
      { id: "m1", conversationId: "conv-1", role: "user", content: "What's this?", createdAt: 4, imageUri: "file:///docs/chat-images/img-1-a.jpg" },
      { id: "m2", conversationId: "conv-1", role: "assistant", content: "A sign.", createdAt: 5 },
    ],
  );
  useSettingsStore.setState({ persistChatHistory: true, webSearchEnabled: true, voiceEnabled: false });
}

async function saveAndPick(password: string | null, options = { includeChats: true, includePhotos: true }) {
  files.next = `content://docs/backup-${Math.random()}`;
  const key = password ? await makeKey(password) : null;
  const saved = await saveBackup(options, key);
  if (saved.status !== "saved") throw new Error(`not saved: ${saved.status}`);
  const picked = await pickBackup();
  if (picked.status !== "picked") throw new Error("not picked");
  return { saved, picked, key };
}

beforeEach(() => {
  files.store.clear();
  files.writable.clear();
  indexed.length = 0;
  useBackupStore.setState({ backup: null });
  seed();
});

describe("save, then restore on an empty phone", () => {
  it("brings back notes, memories, chats and their photos (with a password)", async () => {
    const { picked } = await saveAndPick("hunter22");
    expect(files.store.get(picked.status === "picked" ? [...files.store.keys()][0]! : "")).not.toContain("lake-house");
    // A new phone: nothing there.
    db.notes = [];
    db.memories = [];
    photos.clear();
    useChatStore.getState().clearAllConversations();
    useSettingsStore.setState({ persistChatHistory: false });

    const opened = await unlockBackup(picked.envelope, "hunter22");
    if (!opened.ok) throw new Error(opened.reason);
    const result = await restoreBackup(opened.content, "add");

    expect(result).toEqual({ added: { notes: 2, memories: 1, chats: 1, photos: 1 }, turnedOnKeepChats: true });
    expect(db.notes.map((n) => n.id)).toEqual(["note-1", "note-2"]);
    expect(db.memories.map((m) => m.content)).toEqual(["my locker code is 42"]);
    expect(indexed).toEqual(["note-1", "note-2"]);
    const chats = useChatStore.getState();
    expect(chats.conversations.map((c) => c.title)).toEqual(["Trip"]);
    expect(chats.messages.find((m) => m.id === "m1")?.imageUri).toBe("file:///docs/chat-images/img-1-a.jpg");
    expect(photos.get("img-1-a.jpg")).toBe("/9j/PHOTO");
    expect(useSettingsStore.getState().persistChatHistory).toBe(true);
  });

  it("refuses a wrong password", async () => {
    const { picked } = await saveAndPick("hunter22");
    expect(await unlockBackup(picked.envelope, "hunter23")).toEqual({ ok: false, reason: "wrong-password" });
  });

  it("leaves chats out when asked, and photos out when asked", async () => {
    const noChats = await saveAndPick(null, { includeChats: false, includePhotos: true });
    expect(noChats.picked.status === "picked" && noChats.picked.envelope.summary).toMatchObject({ chats: 0, photos: 0, notes: 2 });
    const noPhotos = await saveAndPick(null, { includeChats: true, includePhotos: false });
    const content = noPhotos.picked.status === "picked" ? noPhotos.picked.envelope.content! : null;
    expect(content?.images).toEqual({});
    expect(content?.messages.find((m) => m.id === "m1")).not.toHaveProperty("imageFile");
  });
});

describe("restoring on a phone that already has things", () => {
  it("Add only adds what's missing, and twice adds nothing", async () => {
    const { picked } = await saveAndPick(null);
    db.notes = db.notes.filter((n) => n.id !== "note-2");
    db.notes.push({ id: "note-3", title: "New", content: "made after the backup", created_at: 9 });
    const opened = await unlockBackup(picked.envelope, null);
    if (!opened.ok) throw new Error("no");
    expect((await restoreBackup(opened.content, "add")).added).toEqual({ notes: 1, memories: 0, chats: 0, photos: 0 });
    expect(db.notes.map((n) => n.id).sort()).toEqual(["note-1", "note-2", "note-3"]);
    expect((await restoreBackup(opened.content, "add")).added).toEqual({ notes: 0, memories: 0, chats: 0, photos: 0 });
  });

  it("Replace on the same phone keeps the photos it restores", async () => {
    const { picked } = await saveAndPick(null);
    const opened = await unlockBackup(picked.envelope, null);
    if (!opened.ok) throw new Error("no");
    await restoreBackup(opened.content, "replace");
    await new Promise((r) => setTimeout(r, 20)); // any late deletion has happened by now
    expect(photos.get("img-1-a.jpg")).toBe("/9j/PHOTO");
    expect(useChatStore.getState().messages.find((m) => m.id === "m1")?.imageUri).toBe("file:///docs/chat-images/img-1-a.jpg");
  });

  it("counts restored memories by text that's new to the phone", async () => {
    const { picked } = await saveAndPick(null);
    db.memories = [{ id: "mem-other-id", content: "My locker code is 42 ", created_at: 9 }];
    const opened = await unlockBackup(picked.envelope, null);
    if (!opened.ok) throw new Error("no");
    expect((await restoreBackup(opened.content, "add")).added.memories).toBe(0);
  });

  it("Replace deletes notes, memories and chats first, and restores settings", async () => {
    const { picked } = await saveAndPick(null);
    db.notes.push({ id: "note-3", title: "New", content: "made after the backup", created_at: 9 });
    db.memories.push({ id: "mem-9", content: "later", created_at: 9 });
    useChatStore.getState().addConversations([{ id: "conv-9", title: "Later", createdAt: 9, updatedAt: 9 }], []);
    useSettingsStore.setState({ webSearchEnabled: false, voiceEnabled: true });
    const opened = await unlockBackup(picked.envelope, null);
    if (!opened.ok) throw new Error("no");
    await restoreBackup(opened.content, "replace");
    expect(db.notes.map((n) => n.id)).toEqual(["note-1", "note-2"]);
    expect(db.memories.map((m) => m.id)).toEqual(["mem-1"]);
    expect(useChatStore.getState().conversations.map((c) => c.id)).toEqual(["conv-1"]);
    expect(db.deletedNoteVectors).toBeGreaterThan(0);
    expect(useSettingsStore.getState()).toMatchObject({ webSearchEnabled: true, voiceEnabled: false });
  });

  it("a Replace that fails in the database changes nothing, and says so", async () => {
    const { picked } = await saveAndPick(null);
    db.notes.push({ id: "note-3", title: "New", content: "made after the backup", created_at: 9 });
    useChatStore.getState().addConversations([{ id: "conv-9", title: "Later", createdAt: 9, updatedAt: 9 }], []);
    const opened = await unlockBackup(picked.envelope, null);
    if (!opened.ok) throw new Error("no");
    db.failInserts = true;
    try {
      const error = await restoreBackup(opened.content, "replace").catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RestoreError);
      expect((error as RestoreError).changed).toBe(false);
    } finally {
      db.failInserts = false;
    }
    expect(db.notes.map((n) => n.id)).toEqual(["note-1", "note-2", "note-3"]);
    expect(useChatStore.getState().conversations.map((c) => c.id)).toContain("conv-9");
  });
});

describe("what a failed backup says", () => {
  it("says a backup too big for the memory free is too big, not that the file moved", async () => {
    await setUp("content://drive/backup", "hunter22");
    vi.spyOn(backupFiles!, "encrypt").mockRejectedValueOnce(
      new Error("Call to function 'OfflineMateBackupFiles.encrypt' has been rejected.\n→ Caused by: java.lang.OutOfMemoryError: Failed to allocate a 72812512 byte allocation"),
    );
    const run = await backUpNow();
    expect(run.tooBig).toBe(true);
    expect(backupProblem(run)).toMatch(/^The backup is too big for the memory free now\. .+turn off Photos in chats/);
    files.writable.delete("content://drive/backup");
    const moved = await backUpNow();
    expect(moved.tooBig).toBeFalsy();
    expect(backupProblem(moved)).toMatch(/moved or deleted/);
    files.writable.add("content://drive/backup");
    expect(backupProblem(await backUpNow())).toBeNull();
  });

  it("says it's too big when writing the file runs out of memory", async () => {
    // Found reviewing 0.15.0: writeText copies the text again, and that failure said the file had moved.
    await setUp("content://drive/backup", "hunter22");
    vi.spyOn(backupFiles!, "writeText").mockRejectedValueOnce(
      Object.assign(new Error("This backup is too big for the memory free now (OutOfMemoryError)."), { code: "TOO_BIG_FOR_MEMORY" }),
    );
    const run = await backUpNow();
    expect(run.tooBig).toBe(true);
    expect(run.failed).toHaveLength(1);
    expect(run.saved).toEqual([]);
    expect(backupProblem(run)).toMatch(/^The backup is too big/);
  });

  it("says the chats were still loading, not that the file moved", () => {
    expect(backupProblem({ saved: [], failed: ["Google Drive"], missingPassword: false, chatsNotLoaded: true })).toBe(
      "Your chats were still loading. Try again in a moment.",
    );
  });
});

const decryptFile = async (uri: string, password: string) => {
  files.next = uri;
  const picked = await pickBackup();
  if (picked.status !== "picked") throw new Error("not picked");
  return unlockBackup(picked.envelope, password);
};
const summaryOf = (uri: string) => JSON.parse(files.store.get(uri)!).summary;

async function setUp(uri: string, password: string | null, weekly = true, options = { includeChats: true, includePhotos: false }) {
  files.next = uri;
  const key = password ? await makeKey(password) : null;
  const saved = await saveBackup(options, key);
  if (saved.status !== "saved") throw new Error("not saved");
  expect(await setUpBackup(saved, options, key, weekly)).toBe(true);
}

describe("the backup that's set up", () => {
  it("weekly: a new copy once a week, encrypted with the saved key", async () => {
    await setUp("content://drive/backup", "hunter22");
    const first = files.store.get("content://drive/backup")!;
    db.notes.push({ id: "note-3", title: "New", content: "added during the week", created_at: 9 });
    await runWeeklyBackupIfDue(Date.now() + 60_000);
    expect(files.store.get("content://drive/backup")).toBe(first); // not a week yet
    await runWeeklyBackupIfDue(Date.now() + WEEK_MS + 60_000);
    const second = files.store.get("content://drive/backup")!;
    expect(second).not.toBe(first);
    expect(summaryOf("content://drive/backup").notes).toBe(3);
    expect(second).not.toContain("added during the week");
    expect((await decryptFile("content://drive/backup", "hunter22")).ok).toBe(true);
  });

  it("weekly off: nothing automatic, but Back up now works", async () => {
    await setUp("content://downloads/backup", null, false);
    const first = files.store.get("content://downloads/backup");
    db.notes.push({ id: "note-4", title: "x", content: "y", created_at: 10 });
    await runWeeklyBackupIfDue(Date.now() + 2 * WEEK_MS);
    expect(files.store.get("content://downloads/backup")).toBe(first);
    expect((await backUpNow()).failed).toEqual([]);
    expect(summaryOf("content://downloads/backup").notes).toBe(3);
  });

  it("several places: each gets every copy; a failed place is reported, not remembered", async () => {
    await setUp("content://drive/backup", "hunter22");
    files.next = "content://downloads/backup";
    expect(await addPlace()).toBe("added");
    expect(useBackupStore.getState().backup?.places.map((p) => p.uri)).toEqual(["content://drive/backup", "content://downloads/backup"]);
    expect((await decryptFile("content://downloads/backup", "hunter22")).ok).toBe(true);

    db.notes.push({ id: "note-5", title: "x", content: "y", created_at: 11 });
    files.writable.delete("content://drive/backup"); // writing there fails now
    const run = await backUpNow();
    expect(run.saved).toHaveLength(1);
    expect(run.failed).toHaveLength(1);
    expect(summaryOf("content://downloads/backup").notes).toBe(3);
    // Nothing about the failure is kept: the next backup simply tries again.
    expect(useBackupStore.getState().backup).not.toHaveProperty("problem");
    files.writable.add("content://drive/backup");
    expect((await backUpNow()).failed).toEqual([]);

    removePlace("content://drive/backup");
    expect(useBackupStore.getState().backup?.places.map((p) => p.uri)).toEqual(["content://downloads/backup"]);
    removePlace("content://downloads/backup"); // the last place stays: Turn off backup removes it
    expect(useBackupStore.getState().backup?.places).toHaveLength(1);
  });

  it("after a failure, later backups really run (the stuck-promise bug)", async () => {
    await setUp("content://downloads/backup", null);
    files.writable.delete("content://downloads/backup");
    expect((await backUpNow()).saved).toEqual([]);
    files.writable.add("content://downloads/backup");
    expect((await backUpNow()).saved).toHaveLength(1);
  });

  it("changing settings saves to every place; an empty password keeps the old one", async () => {
    await setUp("content://drive/backup", "hunter22", true, { includeChats: true, includePhotos: true });
    expect((await changeBackup({ includeChats: false, includePhotos: false, weekly: false }, undefined)).failed).toEqual([]);
    expect(summaryOf("content://drive/backup")).toMatchObject({ chats: 0, notes: 2 });
    expect((await decryptFile("content://drive/backup", "hunter22")).ok).toBe(true);
    expect(useBackupStore.getState().backup).toMatchObject({ encrypted: true, includeChats: false, weekly: false });
    await changeBackup({ includeChats: false, includePhotos: false, weekly: false }, null);
    expect(JSON.parse(files.store.get("content://drive/backup")!).encryption).toBeNull();
  });

  it("a settings change during a backup saves again with the new settings, not the running one's copy", async () => {
    await setUp("content://drive/backup", "hunter22");
    const running = backUpNow(); // started with the password on
    const changed = changeBackup({ includeChats: false, includePhotos: false, weekly: false }, null);
    expect((await running).failed).toEqual([]);
    expect((await changed).failed).toEqual([]);
    expect(JSON.parse(files.store.get("content://drive/backup")!).encryption).toBeNull();
  });

  it("a missing password saves nothing, rather than an unencrypted copy", async () => {
    await setUp("content://drive/backup", "hunter22");
    const before = files.store.get("content://drive/backup");
    const SecureStore = await import("expo-secure-store");
    await SecureStore.deleteItemAsync("offlinemate-backup-key");
    expect((await backUpNow()).missingPassword).toBe(true);
    expect(files.store.get("content://drive/backup")).toBe(before);
  });

  it("isn't set up when the app the file is in won't let it be updated", async () => {
    files.next = "content://read-only/backup";
    const saved = await saveBackup({ includeChats: false, includePhotos: false }, null);
    if (saved.status !== "saved") throw new Error("no");
    files.writable.delete("content://read-only/backup");
    expect(await setUpBackup(saved, { includeChats: false, includePhotos: false }, null, true)).toBe(false);
    expect(useBackupStore.getState().backup).toBeNull();
  });

  it("Turn off backup forgets every place and the key", async () => {
    await setUp("content://drive/backup", "hunter22");
    await turnOffBackup();
    expect(useBackupStore.getState().backup).toBeNull();
    expect(files.writable.has("content://drive/backup")).toBe(false);
  });
});

it("names places by the app that holds them", () => {
  expect(placeLabel("content://com.google.android.apps.docs.storage/document/acc%3D1%3Bdoc%3Dabc")).toBe("Google Drive");
  expect(placeLabel("content://com.android.providers.downloads.documents/document/msf%3A12")).toBe("Downloads");
  expect(placeLabel("content://com.example.cloud/doc/1")).toBeNull();
});

it("cancelling Save as saves nothing", async () => {
  files.next = null;
  expect(await saveBackup({ includeChats: true, includePhotos: true }, null)).toEqual({ status: "cancelled" });
  expect(files.store.size).toBe(0);
});
