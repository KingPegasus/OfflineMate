import { getDb, isSqliteVecReady } from "@/db/database";
import { indexNoteForRetrieval } from "@/context/context-indexer";
import { deleteVectorChunksBySource } from "@/context/vector-store";

export interface NoteRow {
  id: string;
  title: string;
  content: string;
  created_at: number;
}

export function createNote(title: string, content: string) {
  const id = `note-${Date.now()}`;
  const db = getDb();
  db.runSync("INSERT INTO notes (id, title, content, created_at) VALUES (?, ?, ?, ?)", [
    id,
    title,
    content,
    Date.now(),
  ]);
  indexNoteForRetrieval(id, title, content);
  return id;
}

export function listNotes(limit = 20): NoteRow[] {
  const db = getDb();
  return db.getAllSync<NoteRow>(
    "SELECT id, title, content, created_at FROM notes ORDER BY created_at DESC LIMIT ?",
    [limit],
  );
}

/** Every note, oldest first (for backups). */
export function listAllNotes(): NoteRow[] {
  return getDb().getAllSync<NoteRow>("SELECT id, title, content, created_at FROM notes ORDER BY created_at ASC");
}

export function deleteNote(noteId: string) {
  const db = getDb();
  db.runSync("DELETE FROM notes WHERE id = ?", [noteId]);
  deleteVectorChunksBySource("note", noteId);
}


export function countNotes(): number {
  return getDb().getFirstSync<{ n: number }>("SELECT COUNT(*) AS n FROM notes")?.n ?? 0;
}

/** Deletes every note and its search index. Returns how many notes were deleted. */
export function deleteAllNotes(): number {
  const db = getDb();
  let deleted = 0;
  db.withTransactionSync(() => {
    deleted = db.runSync("DELETE FROM notes").changes;
    db.runSync("DELETE FROM vectors WHERE source_type = 'note'");
    if (isSqliteVecReady()) {
      try {
        db.runSync("DELETE FROM vectors_idx WHERE source_type = 'note'");
      } catch {
        // The fallback table above is what's used then.
      }
    }
  });
  return deleted;
}
