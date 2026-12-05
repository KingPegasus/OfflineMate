/** One chat's question, from sending it until its reply is finished. */
export interface ReplyTicket {
  readonly conversationId: string;
  /** True once Stop is pressed in this chat, or the chat is deleted. */
  readonly stopped: boolean;
  /** Settles when it's this chat's turn (true), or when it's stopped while still waiting (false). */
  readonly turn: Promise<boolean>;
  /** Set while the reply is being written, so stopping it can stop the model. */
  onStop: (() => void) | null;
}

interface Entry extends ReplyTicket {
  stopped: boolean;
  start: (canStart: boolean) => void;
}

/**
 * The model can write only one reply at a time, so chats take turns: a question sent in another chat
 * waits for the current reply to finish. Before 0.15.0, the whole app shared one reply. Opening another
 * chat during a reply showed that reply there, and nothing could be sent until it finished.
 */
export class ReplyQueue {
  /** The first one is being answered; the others are waiting, in order. */
  private entries: Entry[] = [];

  /** `onChange` gets the chats in order: the one being answered, then the ones waiting. */
  constructor(private readonly onChange: (conversationIds: string[]) => void) {}

  /** Adds a chat's question, or returns null if that chat is already being answered or waiting. */
  join(conversationId: string): ReplyTicket | null {
    if (this.find(conversationId)) return null;
    let start!: (canStart: boolean) => void;
    const turn = new Promise<boolean>((resolve) => {
      start = resolve;
    });
    const entry: Entry = { conversationId, stopped: false, turn, onStop: null, start };
    this.entries.push(entry);
    if (this.entries.length === 1) start(true);
    this.changed();
    return entry;
  }

  /** Always call this when a question is finished, whatever happened, or the next chat never gets its turn. */
  finish(ticket: ReplyTicket): void {
    const index = this.entries.findIndex((entry) => entry === ticket);
    if (index === -1) return;
    this.entries.splice(index, 1);
    if (index === 0) this.entries[0]?.start(true);
    this.changed();
  }

  /** Stops only this chat's question. The other chats keep their places. */
  stop(conversationId: string): void {
    const entry = this.find(conversationId);
    if (!entry || entry.stopped) return;
    entry.stopped = true;
    if (entry === this.entries[0]) {
      // Keeps its turn until `finish`, so two replies never run together.
      entry.onStop?.();
      return;
    }
    this.entries = this.entries.filter((other) => other !== entry);
    entry.start(false);
    this.changed();
  }

  private find(conversationId: string): Entry | undefined {
    return this.entries.find((entry) => entry.conversationId === conversationId);
  }

  private changed(): void {
    this.onChange(this.entries.map((entry) => entry.conversationId));
  }
}
