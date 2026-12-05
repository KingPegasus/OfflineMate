import { DatabaseSync } from "node:sqlite";
import { listAllMemories, memoryKey, removeDuplicateMemories, saveImportantMemory } from "@/context/long-term-memory";

// A real SQLite database, so SQL that only works for A–Z (like lower()) can't hide here.
const sqlite = vi.hoisted(() => ({ db: null as unknown as import("node:sqlite").DatabaseSync }));
vi.mock("@/db/database", () => ({
  getDb: () => ({
    runSync: (sql: string, params: unknown[] = []) => {
      const r = sqlite.db.prepare(sql).run(...(params as never[]));
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    getAllSync: (sql: string, params: unknown[] = []) => sqlite.db.prepare(sql).all(...(params as never[])),
    getFirstSync: (sql: string, params: unknown[] = []) => sqlite.db.prepare(sql).get(...(params as never[])) ?? null,
  }),
}));

beforeEach(() => {
  sqlite.db = new DatabaseSync(":memory:");
  sqlite.db.exec("CREATE TABLE conversation_memory (id TEXT PRIMARY KEY NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL)");
});

it("keeps the newest of each memory, ignoring case and spacing, and runs safely again", () => {
  const add = sqlite.db.prepare("INSERT INTO conversation_memory VALUES (?, ?, ?)");
  add.run("a", "my sister's birthday is 4 May", 1);
  add.run("b", "My sister's birthday is 4 May ", 3);
  add.run("c", "my sister's  birthday is 4 May", 2);
  add.run("d", "my locker code is 42", 5);
  add.run("e", "my locker code is 42", 5); // same time: one is still kept
  add.run("f", "parking is on level 3", 4);
  add.run("g", "my town is évora", 6);
  add.run("h", "MY TOWN IS ÉVORA", 7);
  expect(removeDuplicateMemories()).toBe(4);
  const left = sqlite.db.prepare("SELECT id FROM conversation_memory ORDER BY id").all().map((r) => (r as { id: string }).id);
  expect(left).toEqual(["b", "e", "f", "h"]);
  expect(removeDuplicateMemories()).toBe(0);
});

it("saying the same thing again in other letters doesn't add a copy, in any language", () => {
  saveImportantMemory("my town is évora");
  saveImportantMemory("MY TOWN IS ÉVORA");
  saveImportantMemory("Мой город Москва");
  saveImportantMemory("мой город москва");
  expect(listAllMemories().map((m) => m.content)).toEqual(["my town is évora", "Мой город Москва"]);
  expect(memoryKey("  My  Town ")).toBe(memoryKey("my town"));
});
