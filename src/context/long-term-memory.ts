import { getDb } from "@/db/database";

/**
 * Saves a memory. Saying the same thing again ("remember my locker code is 42" twice) doesn't add a copy: the
 * existing one is moved to the top instead. Case and spacing don't matter.
 */
export function saveImportantMemory(content: string) {
  const db = getDb();
  const same = db.getFirstSync<{ id: string }>(
    "SELECT id FROM conversation_memory WHERE lower(trim(content)) = lower(trim(?)) LIMIT 1",
    [content],
  );
  if (same?.id) {
    db.runSync("UPDATE conversation_memory SET created_at = ? WHERE id = ?", [Date.now(), same.id]);
    return same.id;
  }
  const id = `mem-${Date.now()}`;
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
 * Keeps one of each memory (the newest), ignoring case and spacing, like `saveImportantMemory`. Older versions saved
 * a copy every time something was said again, and a restore can add one, so this runs at startup and after restores.
 * Returns how many copies were removed.
 */
export const REMOVE_DUPLICATE_MEMORIES_SQL = `DELETE FROM conversation_memory WHERE EXISTS (
  SELECT 1 FROM conversation_memory AS newer
  WHERE lower(trim(newer.content)) = lower(trim(conversation_memory.content))
    AND (newer.created_at > conversation_memory.created_at
      OR (newer.created_at = conversation_memory.created_at AND newer.rowid > conversation_memory.rowid))
)`;

export function removeDuplicateMemories(): number {
  return getDb().runSync(REMOVE_DUPLICATE_MEMORIES_SQL).changes;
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
