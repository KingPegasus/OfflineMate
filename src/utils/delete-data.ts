export interface DeleteCounts {
  chats: number;
  memories: number;
  notes: number;
}

export type DeleteSelection = Record<keyof DeleteCounts, boolean>;

/** Ticked by default: what "Clear chats and memories" used to delete. Notes are the hardest to recreate. */
export const DEFAULT_SELECTION: DeleteSelection = { chats: true, memories: true, notes: false };

const WORDS: Record<keyof DeleteCounts, [string, string]> = {
  chats: ["chat", "chats"],
  memories: ["memory", "memories"],
  notes: ["note", "notes"],
};

/** "3 chats and 30 notes", only for what's ticked and not empty; "" when there's nothing to delete. */
export function describeDeletion(selection: DeleteSelection, counts: DeleteCounts): string {
  const parts = (Object.keys(WORDS) as (keyof DeleteCounts)[])
    .filter((k) => selection[k] && counts[k] > 0)
    .map((k) => `${counts[k]} ${counts[k] === 1 ? WORDS[k][0] : WORDS[k][1]}`);
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** The confirmation: what goes, that it's final, and whether a backup still has it. */
export function confirmDeletion(what: string, backup: "set-up" | "none" | "unavailable"): string {
  // The next backup saves over the files without what's deleted, so the backup only keeps it until then.
  const note = backup === "set-up" ? " Your backup keeps it only until the next backup." : backup === "none" ? " You have no backup." : "";
  return `Delete ${what}? This can't be undone.${note}`;
}
