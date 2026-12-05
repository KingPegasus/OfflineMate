import { confirmDeletion, DEFAULT_SELECTION, describeDeletion } from "@/utils/delete-data";

// A tiny database: notes and their search chunks.
const db = vi.hoisted(() => ({ notes: 0, noteChunks: 0, otherChunks: 0, vecReady: true, vecNoteChunks: 0 }));
vi.mock("@/db/database", () => ({
  isSqliteVecReady: () => db.vecReady,
  getDb: () => ({
    withTransactionSync: (fn: () => void) => fn(),
    runSync: (sql: string) => {
      if (sql === "DELETE FROM notes") {
        const changes = db.notes;
        db.notes = 0;
        return { changes, lastInsertRowId: 0 };
      }
      if (sql === "DELETE FROM vectors WHERE source_type = 'note'") db.noteChunks = 0;
      if (sql === "DELETE FROM vectors_idx WHERE source_type = 'note'") db.vecNoteChunks = 0;
      return { changes: 0, lastInsertRowId: 0 };
    },
    getFirstSync: () => ({ n: db.notes }),
  }),
}));
vi.mock("@/context/context-indexer", () => ({ indexNoteForRetrieval: () => {} }));

import { countNotes, deleteAllNotes } from "@/db/notes-repository";

describe("Delete data", () => {
  const counts = { chats: 3, memories: 1, notes: 30 };

  it("starts with chats and memories ticked, not notes", () => {
    expect(DEFAULT_SELECTION).toEqual({ chats: true, memories: true, notes: false });
    expect(describeDeletion(DEFAULT_SELECTION, counts)).toBe("3 chats and 1 memory");
  });

  it("names only what's ticked and not empty", () => {
    expect(describeDeletion({ chats: true, memories: false, notes: true }, counts)).toBe("3 chats and 30 notes");
    expect(describeDeletion({ chats: true, memories: true, notes: true }, counts)).toBe("3 chats, 1 memory and 30 notes");
    expect(describeDeletion({ chats: true, memories: true, notes: false }, { chats: 0, memories: 0, notes: 5 })).toBe("");
  });

  it("says it's final, and whether a backup still has it", () => {
    expect(confirmDeletion("30 notes", "set-up")).toBe("Delete 30 notes? This can't be undone. Your backup keeps it only until the next backup.");
    expect(confirmDeletion("30 notes", "none")).toBe("Delete 30 notes? This can't be undone. You have no backup.");
    expect(confirmDeletion("30 notes", "unavailable")).toBe("Delete 30 notes? This can't be undone.");
  });

  it("deleting notes also deletes their search index, and nothing else", () => {
    Object.assign(db, { notes: 30, noteChunks: 45, otherChunks: 7, vecReady: true, vecNoteChunks: 45 });
    expect(countNotes()).toBe(30);
    expect(deleteAllNotes()).toBe(30);
    expect(db).toMatchObject({ notes: 0, noteChunks: 0, vecNoteChunks: 0, otherChunks: 7 });
  });
});
