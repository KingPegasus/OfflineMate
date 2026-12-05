import { getDb } from "@/db/database";

/**
 * Saves a memory. Saying the same thing again ("remember my locker code is 42" twice) doesn't add a copy: the
 * existing one is moved to the top instead. Case and spacing don't matter.
 */
export function saveImportantMemory(content: string) {
  const db = getDb();
  const key = memoryKey(content);
  const same = db
    .getAllSync<{ id: string; content: string }>("SELECT id, content FROM conversation_memory")
    .find((m) => memoryKey(m.content) === key);
  if (same?.id) {
    db.runSync("UPDATE conversation_memory SET created_at = ? WHERE id = ?", [Date.now(), same.id]);
    return same.id;
  }
  const id = `mem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; // two saves in one millisecond get two ids
  db.runSync("INSERT INTO conversation_memory (id, content, created_at) VALUES (?, ?, ?)", [
    id,
    content,
    Date.now(),
  ]);
  return id;
}

export function getImportantMemories(limit = 10) {
  const db = getDb();
  return db.getAllSync<{ id: string; content: string; created_at: number }>(
    "SELECT id, content, created_at FROM conversation_memory ORDER BY created_at DESC LIMIT ?",
    [limit],
  );
}


/** Every memory, oldest first (for backups). */
export function listAllMemories() {
  return getDb().getAllSync<{ id: string; content: string; created_at: number }>(
    "SELECT id, content, created_at FROM conversation_memory ORDER BY created_at ASC",
  );
}

/**
 * What makes two memories the same: case and spacing don't matter, in any language. This is done here, not in SQL,
 * because SQLite's lower() only changes A–Z, so "MY TOWN IS ÉVORA" and "my town is évora" were kept as two.
 */
export function memoryKey(content: string): string {
  return content.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Keeps one of each memory (the newest), ignoring case and spacing, like `saveImportantMemory`. Older versions saved
 * a copy every time something was said again, and a restore can add one, so this runs at startup and after restores.
 * Returns how many copies were removed.
 */
export function removeDuplicateMemories(): number {
  const db = getDb();
  const rows = db.getAllSync<{ id: string; content: string; created_at: number; rid: number }>(
    "SELECT id, content, created_at, rowid AS rid FROM conversation_memory",
  );
  const newest = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const key = memoryKey(row.content);
    const kept = newest.get(key);
    if (!kept || row.created_at > kept.created_at || (row.created_at === kept.created_at && row.rid > kept.rid)) {
      newest.set(key, row);
    }
  }
  const keep = new Set([...newest.values()].map((r) => r.id));
  let removed = 0;
  for (const row of rows) {
    if (!keep.has(row.id)) removed += db.runSync("DELETE FROM conversation_memory WHERE id = ?", [row.id]).changes;
  }
  return removed;
}

/** Deletes one memory (Notes tab → Memories). */
export function deleteImportantMemory(id: string) {
  getDb().runSync("DELETE FROM conversation_memory WHERE id = ?", [id]);
}

/** How many "remember …" memories are saved on the device (for Settings). */
export function countImportantMemories(): number {
  const db = getDb();
  return db.getFirstSync<{ n: number }>("SELECT COUNT(*) AS n FROM conversation_memory")?.n ?? 0;
}

/** Delete every saved memory. Deleting a chat leaves its memories, so Settings offers this separately. Returns the count removed. */
export function clearImportantMemories(): number {
  return getDb().runSync("DELETE FROM conversation_memory").changes;
}
