/**
 * The chat whose question is being answered, so a reminder or event a tool sets can be tied to it. Chats take turns
 * (`ReplyQueue`), so only one is answered at a time. A correction ("I said 10 am") then moves only the reminder or
 * event set in that chat, not one set last in another chat.
 */
let current: string | null = null;

export function setToolConversation(conversationId: string | null): void {
  current = conversationId;
}

export function toolConversation(): string | null {
  return current;
}
