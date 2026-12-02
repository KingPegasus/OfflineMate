import { create } from "zustand";
import { persist } from "zustand/middleware";
import * as SecureStore from "expo-secure-store";
import type { ChatConversation, ChatMessage, ModelSetupKind, ModelTier } from "@/types/assistant";
import { createChangeOnlyStorage } from "@/stores/chat-storage";
import { useSettingsStore } from "@/stores/settings-store";
import { deleteChatImages, pruneUnreferencedChatImages } from "@/utils/chat-images";

const DEFAULT_CONVERSATION_TITLE = "New chat";
const MAX_TITLE_LENGTH = 60;

function normalizeConversationTitle(input?: string) {
  const trimmed = (input ?? "").replace(/\s+/g, " ").trim();
  if (!trimmed) return DEFAULT_CONVERSATION_TITLE;
  if (trimmed.length <= MAX_TITLE_LENGTH) return trimmed;
  return `${trimmed.slice(0, MAX_TITLE_LENGTH - 3).trimEnd()}...`;
}

/** A problem with a chat's last question, shown only in that chat. */
export interface ChatError {
  message: string;
  /** Tier whose model must be downloaded/fixed in Settings to clear this error, if any. */
  tier: ModelTier | null;
  /** What kind of setup problem this is, so Chat can word and style it (see ModelSetupKind). */
  kind: ModelSetupKind | null;
}

interface ChatState {
  conversations: ChatConversation[];
  activeConversationId: string | null;
  messages: ChatMessage[];
  /**
   * Chats with a question being answered (the first) or waiting (`ReplyQueue`). The streaming text below
   * belongs to the first, so show it only in that chat.
   */
  replyQueue: string[];
  streamingResponse: string;
  streamingThinking: string[];
  streamingHasThinkTag: boolean;
  streamingThinkClosed: boolean;
  /** True while any chat is being answered, not just the open one. */
  isLoading: boolean;
  /** By conversation id. */
  errors: Record<string, ChatError>;
  createConversation: (seedTitle?: string) => string;
  selectConversation: (conversationId: string) => void;
  deleteConversation: (conversationId: string) => void;
  renameConversation: (conversationId: string, nextTitle: string) => void;
  pushMessage: (message: ChatMessage, conversationId?: string) => void;
  clearMessages: () => void;
  /** Delete every chat (Settings "Delete data", and turning off chat history). */
  /** Returns when the chat photos are deleted too (a restore waits for that before saving its own). */
  clearAllConversations: () => Promise<void>;
  /** Adds chats from a backup. Chats with an id that's already here are skipped. */
  addConversations: (conversations: ChatConversation[], messages: ChatMessage[]) => void;
  setStreamingResponse: (text: string) => void;
  setStreamingThinking: (steps: string[]) => void;
  setStreamingHasThinkTag: (value: boolean) => void;
  setStreamingThinkClosed: (value: boolean) => void;
  setReplyQueue: (conversationIds: string[]) => void;
  setError: (
    conversationId: string,
    message: string | null,
    tier?: ModelTier | null,
    kind?: ModelSetupKind | null,
  ) => void;
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
}

/** The part of the store that's saved on the phone. */
type SavedChats = Pick<ChatState, "messages" | "conversations" | "activeConversationId">;

/** Always the same object, so it's saved only once while "Keep chats" is off. */
const NO_SAVED_CHATS: SavedChats = { messages: [], conversations: [], activeConversationId: null };

const secureStorage = {
  getItem: (name: string) => SecureStore.getItemAsync(name),
  setItem: (name: string, value: string) => SecureStore.setItemAsync(name, value),
  removeItem: (name: string) => SecureStore.deleteItemAsync(name),
};

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
      conversations: [],
      activeConversationId: null,
      messages: [],
      replyQueue: [],
      streamingResponse: "",
      streamingThinking: [],
      streamingHasThinkTag: false,
      streamingThinkClosed: false,
      isLoading: false,
      errors: {},
      createConversation: (seedTitle) => {
        const now = Date.now();
        const id = `conv-${now}-${Math.random().toString(36).slice(2, 8)}`;
        const title = normalizeConversationTitle(seedTitle);
        set((state) => ({
          conversations: [{ id, title, createdAt: now, updatedAt: now }, ...state.conversations],
          activeConversationId: id,
        }));
        return id;
      },
      selectConversation: (conversationId) => {
        set((state) => {
          if (!state.conversations.some((it) => it.id === conversationId)) return {};
          return { activeConversationId: conversationId };
        });
      },
      deleteConversation: (conversationId) => {
        void deleteChatImages(
          get().messages.filter((m) => m.conversationId === conversationId).map((m) => m.imageUri),
        );
        set((state) => {
          const nextConversations = state.conversations.filter((it) => it.id !== conversationId);
          const nextMessages = state.messages.filter((m) => m.conversationId !== conversationId);
          let nextActive = state.activeConversationId;
          if (state.activeConversationId === conversationId) {
            nextActive = nextConversations[0]?.id ?? null;
          }
          return {
            conversations: nextConversations,
            messages: nextMessages,
            activeConversationId: nextActive,
            errors: withoutKey(state.errors, conversationId),
          };
        });
      },
      renameConversation: (conversationId, nextTitle) => {
        set((state) => ({
          conversations: state.conversations.map((conversation) =>
            conversation.id === conversationId
              ? {
                  ...conversation,
                  title: normalizeConversationTitle(nextTitle),
                  updatedAt: Date.now(),
                }
              : conversation,
          ),
        }));
      },
      pushMessage: (message, conversationId) =>
        set((state) => {
          let targetConversationId = conversationId ?? state.activeConversationId;
          let nextConversationsBase = state.conversations;
          const targetExists = targetConversationId
            ? state.conversations.some((conversation) => conversation.id === targetConversationId)
            : false;
          if (targetConversationId && !targetExists) {
            return {};
          }
          let createdConversation = false;
          if (!targetConversationId) {
            const now = Date.now();
            targetConversationId = `conv-${now}-${Math.random().toString(36).slice(2, 8)}`;
            createdConversation = true;
            nextConversationsBase = [
              {
                id: targetConversationId,
                title:
                  message.role === "user"
                    ? normalizeConversationTitle(message.content)
                    : DEFAULT_CONVERSATION_TITLE,
                createdAt: now,
                updatedAt: now,
              },
              ...state.conversations,
            ];
          }
          const now = Date.now();
          const withConversation = { ...message, conversationId: targetConversationId };
          const nextMessages = [...state.messages, withConversation];
          const nextConversations = nextConversationsBase.map((conversation) =>
            conversation.id === targetConversationId
              ? {
                  ...conversation,
                  title:
                    conversation.title === DEFAULT_CONVERSATION_TITLE && withConversation.role === "user"
                      ? normalizeConversationTitle(withConversation.content)
                      : conversation.title,
                  updatedAt: now,
                }
              : conversation,
          );
          const nextState: Pick<ChatState, "messages" | "conversations" | "activeConversationId"> = {
            messages: nextMessages,
            conversations: nextConversations,
            activeConversationId: state.activeConversationId,
          };
          if (createdConversation) {
            nextState.activeConversationId = targetConversationId;
          }
          return nextState;
        }),
      clearMessages: () =>
        set((state) => {
          const active = state.activeConversationId;
          if (!active) return {};
          void deleteChatImages(state.messages.filter((m) => m.conversationId === active).map((m) => m.imageUri));
          return {
            messages: state.messages.filter((m) => m.conversationId !== active),
            conversations: state.conversations.filter((c) => c.id !== active),
            activeConversationId:
              state.conversations.find((c) => c.id !== active)?.id ?? null,
            errors: withoutKey(state.errors, active),
          };
        }),
      clearAllConversations: () => {
        // Only photos in chats: one attached in the message box but not sent yet must survive.
        const deleting = deleteChatImages(get().messages.map((m) => m.imageUri));
        set({
          conversations: [],
          messages: [],
          activeConversationId: null,
          errors: {},
        });
        return deleting;
      },
      addConversations: (conversations, messages) =>
        set((state) => {
          const have = new Set(state.conversations.map((c) => c.id));
          const added = conversations.filter((c) => !have.has(c.id));
          if (added.length === 0) return {};
          const ids = new Set(added.map((c) => c.id));
          return {
            conversations: [...state.conversations, ...added].sort((a, b) => b.updatedAt - a.updatedAt),
            messages: [...state.messages, ...messages.filter((m) => m.conversationId && ids.has(m.conversationId))],
            activeConversationId: state.activeConversationId ?? added[0]?.id ?? null,
          };
        }),
      setStreamingResponse: (streamingResponse) => set({ streamingResponse }),
      setStreamingThinking: (streamingThinking) => set({ streamingThinking }),
      setStreamingHasThinkTag: (streamingHasThinkTag) => set({ streamingHasThinkTag }),
      setStreamingThinkClosed: (streamingThinkClosed) => set({ streamingThinkClosed }),
      setReplyQueue: (replyQueue) => set({ replyQueue, isLoading: replyQueue.length > 0 }),
      setError: (conversationId, message, tier = null, kind = null) =>
        set((state) => {
          if (message !== null) return { errors: { ...state.errors, [conversationId]: { message, tier, kind } } };
          return conversationId in state.errors ? { errors: withoutKey(state.errors, conversationId) } : {};
        }),
    }),
    {
      name: "offlinemate-chat",
      storage: createChangeOnlyStorage<SavedChats>(secureStorage),
      version: 2,
      migrate: (persisted: unknown, version): SavedChats => {
        const p = (persisted ?? {}) as Record<string, unknown>;
        if (version >= 2) {
          if ((p.activeConversationId as string | null | undefined) || !Array.isArray(p.conversations)) {
            return p as unknown as SavedChats;
          }
          const conversations = p.conversations as ChatConversation[];
          return {
            ...p,
            activeConversationId: conversations[0]?.id ?? null,
          } as unknown as SavedChats;
        }
        const oldMessages = Array.isArray(p.messages) ? (p.messages as ChatMessage[]) : [];
        if (oldMessages.length === 0) {
          return {
            conversations: [],
            activeConversationId: null,
            messages: [],
          };
        }
        const now = Date.now();
        const conversationId = `conv-migrated-${now}`;
        const title =
          oldMessages.find((m) => m.role === "user")?.content?.slice(0, 60) ||
          "Previous chat";
        return {
          conversations: [{ id: conversationId, title, createdAt: now, updatedAt: now }],
          activeConversationId: conversationId,
          messages: oldMessages.map((m) => ({ ...m, conversationId })),
        };
      },
      // Saved chats are loaded now, so any photo copy they don't reference is safe to delete.
      onRehydrateStorage: () => (state, error) => {
        // If loading failed we can't tell which photos are still in a chat, so keep them all.
        if (error) return;
        void pruneUnreferencedChatImages((state?.messages ?? []).map((m) => m.imageUri)).then((n) => {
          if (n > 0) console.log("[OfflineMate] Removed unused chat images:", n);
        });
      },
      partialize: (s): SavedChats => {
        const settings = useSettingsStore.getState();
        if (!settings.persistChatHistory) {
          return NO_SAVED_CHATS;
        }
        return {
          messages: s.messages,
          conversations: s.conversations,
          activeConversationId: s.activeConversationId,
        };
      },
    },
  ),
);

