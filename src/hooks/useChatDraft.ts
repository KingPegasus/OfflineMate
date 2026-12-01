import { useCallback, useState } from "react";

/** Text and a photo in the message box that haven't been sent. */
export interface ChatDraft {
  text: string;
  imageUri: string | null;
}

const EMPTY_DRAFT: ChatDraft = { text: "", imageUri: null };

/** The draft key before the first chat exists. */
const NO_CHAT = "";

export type DraftChange = Partial<ChatDraft> | ((draft: ChatDraft) => Partial<ChatDraft>);

/** Changes one chat's draft and leaves the others alone. Empty drafts aren't kept. */
export function changeDraft(
  drafts: Record<string, ChatDraft>,
  key: string,
  change: DraftChange,
): Record<string, ChatDraft> {
  const draft = drafts[key] ?? EMPTY_DRAFT;
  const next = { ...draft, ...(typeof change === "function" ? change(draft) : change) };
  const others = Object.fromEntries(Object.entries(drafts).filter(([k]) => k !== key));
  return next.text === "" && next.imageUri === null ? others : { ...others, [key]: next };
}

/**
 * The message box's draft, kept for each chat. Before 0.15.0 all chats shared one, so a photo attached in
 * one chat could be sent in another. `setDraft` always changes the chat that was open when it was
 * created, so a photo chosen before switching chats goes to the chat where it was started.
 */
export function useChatDraft(conversationId: string | null) {
  const [drafts, setDrafts] = useState<Record<string, ChatDraft>>({});
  const key = conversationId ?? NO_CHAT;
  const setDraft = useCallback(
    (change: DraftChange) => setDrafts((all) => changeDraft(all, key, change)),
    [key],
  );
  return { draft: drafts[key] ?? EMPTY_DRAFT, setDraft };
}
