import { initializeSchema } from "@/db/schema";
import { getDb } from "@/db/database";
import { removeDuplicateMemories } from "@/context/long-term-memory";

function hasColumn(tableName: string, columnName: string) {
  const db = getDb();
  const rows = db.getAllSync<{ name: string }>(`PRAGMA table_info(${tableName})`);
  return rows.some((row) => row.name === columnName);
}

export function runMigrations() {
  initializeSchema();
  const db = getDb();
  if (!hasColumn("vectors", "chunk_order")) {
    db.execSync("ALTER TABLE vectors ADD COLUMN chunk_order INTEGER NOT NULL DEFAULT 0;");
  }
  try {
    const removed = removeDuplicateMemories();
    if (removed > 0) console.log("[OfflineMate] Removed duplicate memories:", removed);
  } catch (e) {
    console.warn("[OfflineMate] Couldn't remove duplicate memories:", e);
  }
}

