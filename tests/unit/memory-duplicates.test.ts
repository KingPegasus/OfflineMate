import { DatabaseSync } from "node:sqlite";
import { REMOVE_DUPLICATE_MEMORIES_SQL } from "@/context/long-term-memory";

vi.mock("@/db/database", () => ({ getDb: () => ({}) }));

it("keeps the newest of each memory, ignoring case and spacing, and runs safely again", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE conversation_memory (id TEXT PRIMARY KEY NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL)");
  const add = db.prepare("INSERT INTO conversation_memory VALUES (?, ?, ?)");
  add.run("a", "my sister's birthday is 4 May", 1);
  add.run("b", "My sister's birthday is 4 May ", 3);
  add.run("c", "my sister's birthday is 4 May", 2);
  add.run("d", "my locker code is 42", 5);
  add.run("e", "my locker code is 42", 5); // same time: one is still kept
  add.run("f", "parking is on level 3", 4);
  expect(db.prepare(REMOVE_DUPLICATE_MEMORIES_SQL).run().changes).toBe(3);
  const left = db.prepare("SELECT id FROM conversation_memory ORDER BY id").all().map((r) => (r as { id: string }).id);
  expect(left).toEqual(["b", "e", "f"]);
  expect(db.prepare(REMOVE_DUPLICATE_MEMORIES_SQL).run().changes).toBe(0);
});
