import { deleteImportantMemory, listAllMemories, saveImportantMemory } from "@/context/long-term-memory";

const table = vi.hoisted(() => ({ rows: [] as { id: string; content: string; created_at: number }[] }));
vi.mock("@/db/database", () => ({
  getDb: () => ({
    runSync: (sql: string, params: unknown[] = []) => {
      if (sql.startsWith("INSERT")) table.rows.push({ id: String(params[0]), content: String(params[1]), created_at: Number(params[2]) });
      if (sql.startsWith("UPDATE conversation_memory")) {
        const row = table.rows.find((r) => r.id === params[1]);
        if (row) row.created_at = Number(params[0]);
      }
      if (sql.startsWith("DELETE FROM conversation_memory WHERE id = ?")) table.rows = table.rows.filter((r) => r.id !== params[0]);
      return { changes: 1, lastInsertRowId: 0 };
    },
    getFirstSync: (_sql: string, params: unknown[] = []) =>
      table.rows.find((r) => r.content.trim().toLowerCase() === String(params[0]).trim().toLowerCase()) ?? null,
    getAllSync: () => [...table.rows].sort((a, b) => a.created_at - b.created_at),
  }),
}));

it("Notes → Memories can delete one memory and keep the rest", () => {
  table.rows = [];
  table.rows.push({ id: "mem-1", content: "my locker code is 42", created_at: 1 }, { id: "mem-2", content: "parking is on level 3", created_at: 2 });
  deleteImportantMemory("mem-1");
  expect(listAllMemories().map((m) => m.content)).toEqual(["parking is on level 3"]);
  saveImportantMemory("I'm vegetarian");
  expect(listAllMemories()).toHaveLength(2);
});

it("saying the same thing again doesn't add a copy", () => {
  table.rows = [];
  saveImportantMemory("my sister's birthday is 4 May");
  saveImportantMemory("My sister's birthday is 4 May ");
  expect(listAllMemories()).toHaveLength(1);
  saveImportantMemory("my brother's birthday is 9 June");
  expect(listAllMemories()).toHaveLength(2);
});
