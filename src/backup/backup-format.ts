import type { ChatConversation, ChatMessage } from "@/types/assistant";

/**
 * The OfflineMate backup file: one JSON file that the user saves wherever they like (Google Drive, Downloads…).
 *
 * {
 *   "app": "OfflineMate", "kind": "backup", "format": 1, "createdAt": 1764670000000, "appVersion": "0.15.0",
 *   "summary": { "notes": 3, "memories": 2, "chats": 1, "photos": 0 },
 *   "encryption": null | { "cipher": "AES-256-GCM", "kdf": "PBKDF2-HMAC-SHA256", "iterations": 600000,
 *                          "salt": base64, "nonce": base64 },
 *   "content": {...}      (no password)
 *   "data": base64        (with a password: the content, encrypted)
 * }
 *
 * The summary is only counts, so the restore screen can say what's in a file before asking for its password.
 * Models and the search index are never included: models can be downloaded again, and notes are indexed again
 * after a restore. Change `BACKUP_FORMAT` only when older apps can't read the new files.
 */
export const BACKUP_FORMAT = 1;
export const BACKUP_MIME = "application/json";
/** Bigger than any real backup; stops the app reading a huge file it was pointed at by mistake. */
export const MAX_BACKUP_BYTES = 200 * 1024 * 1024;
/** OWASP's 2023 advice for PBKDF2-HMAC-SHA256. About a second on a phone. */
export const KDF_ITERATIONS = 600_000;
/** The most a backup file may ask for: well above any we write, low enough that a wrong file fails in seconds. */
export const MAX_KDF_ITERATIONS = 10_000_000;
export const MIN_PASSWORD_LENGTH = 6;

export interface BackupNote {
  id: string;
  title: string;
  content: string;
  created_at: number;
}

export interface BackupMemory {
  id: string;
  content: string;
  created_at: number;
}

/** A chat message as saved: `imageFile` is a file name in `content.images` instead of a path on one phone. */
export type BackupMessage = Omit<ChatMessage, "imageUri"> & { imageFile?: string };

export interface BackupSettings {
  webSearchEnabled?: boolean;
  voiceEnabled?: boolean;
  showTechnicalDetails?: boolean;
}

export interface BackupContent {
  notes: BackupNote[];
  memories: BackupMemory[];
  conversations: ChatConversation[];
  messages: BackupMessage[];
  /** Photos sent in chats, by file name, as base64 JPEG. */
  images: Record<string, string>;
  settings: BackupSettings;
}

export interface BackupSummary {
  notes: number;
  memories: number;
  chats: number;
  photos: number;
}

export interface BackupEncryption {
  cipher: "AES-256-GCM";
  kdf: "PBKDF2-HMAC-SHA256";
  iterations: number;
  salt: string;
  nonce: string;
}

export interface BackupEnvelope {
  app: "OfflineMate";
  kind: "backup";
  format: number;
  createdAt: number;
  appVersion: string;
  summary: BackupSummary;
  encryption: BackupEncryption | null;
  content?: BackupContent;
  data?: string;
}

/** The crypto the backup needs; the app uses the native module, tests use Node. */
export interface BackupCrypto {
  randomBytes(count: number): string;
  deriveKey(password: string, saltB64: string, iterations: number): Promise<string>;
  encrypt(text: string, keyB64: string, nonceB64: string): Promise<string>;
  decrypt(dataB64: string, keyB64: string, nonceB64: string): Promise<string>;
}

/** A saved key, so weekly backups can be encrypted without asking for the password each time. */
export interface BackupKey {
  key: string;
  salt: string;
  iterations: number;
}

export function summarize(content: BackupContent): BackupSummary {
  return {
    notes: content.notes.length,
    memories: content.memories.length,
    chats: content.conversations.length,
    photos: Object.keys(content.images).length,
  };
}

export async function makeBackupKey(password: string, crypto: BackupCrypto): Promise<BackupKey> {
  const salt = crypto.randomBytes(16);
  return { key: await crypto.deriveKey(password, salt, KDF_ITERATIONS), salt, iterations: KDF_ITERATIONS };
}

/** Builds the file's text. With a key, the content is encrypted with a new random nonce. */
export async function buildBackup(
  content: BackupContent,
  meta: { createdAt: number; appVersion: string },
  key: BackupKey | null,
  crypto: BackupCrypto | null,
): Promise<string> {
  const base = {
    app: "OfflineMate" as const,
    kind: "backup" as const,
    format: BACKUP_FORMAT,
    createdAt: meta.createdAt,
    appVersion: meta.appVersion,
    summary: summarize(content),
  };
  if (!key) return JSON.stringify({ ...base, encryption: null, content } satisfies BackupEnvelope);
  if (!crypto) throw new Error("Encryption isn't available.");
  const nonce = crypto.randomBytes(12);
  const data = await crypto.encrypt(JSON.stringify(content), key.key, nonce);
  const encryption: BackupEncryption = {
    cipher: "AES-256-GCM",
    kdf: "PBKDF2-HMAC-SHA256",
    iterations: key.iterations,
    salt: key.salt,
    nonce,
  };
  return JSON.stringify({ ...base, encryption, data } satisfies BackupEnvelope);
}

export type ParsedBackup =
  | { ok: true; envelope: BackupEnvelope }
  | { ok: false; reason: "not-backup" | "newer" | "damaged" };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string";
const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Reads the outside of a backup file: is it one, can this app read it, and is it encrypted. */
export function parseBackup(text: string): ParsedBackup {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: text.trimStart().startsWith("{") ? "damaged" : "not-backup" };
  }
  if (!isObject(json) || json.app !== "OfflineMate" || json.kind !== "backup") return { ok: false, reason: "not-backup" };
  if (typeof json.format !== "number") return { ok: false, reason: "damaged" };
  if (json.format > BACKUP_FORMAT) return { ok: false, reason: "newer" };
  const enc = json.encryption;
  const encrypted =
    isObject(enc) &&
    enc.cipher === "AES-256-GCM" &&
    enc.kdf === "PBKDF2-HMAC-SHA256" &&
    typeof enc.iterations === "number" &&
    enc.iterations >= 1000 &&
    // A damaged or crafted file mustn't make the phone hash for minutes before saying the password is wrong.
    enc.iterations <= MAX_KDF_ITERATIONS &&
    isText(enc.salt) &&
    isText(enc.nonce) &&
    isText(json.data);
  if (enc !== null && !encrypted) return { ok: false, reason: "damaged" };
  if (enc === null && !isObject(json.content)) return { ok: false, reason: "damaged" };
  const s = isObject(json.summary) ? json.summary : {};
  const count = (v: unknown) => (typeof v === "number" && v >= 0 ? Math.floor(v) : 0);
  return {
    ok: true,
    envelope: {
      app: "OfflineMate",
      kind: "backup",
      format: json.format,
      createdAt: isTime(json.createdAt) ? json.createdAt : 0,
      appVersion: isText(json.appVersion) ? json.appVersion : "",
      summary: { notes: count(s.notes), memories: count(s.memories), chats: count(s.chats), photos: count(s.photos) },
      encryption: encrypted ? (enc as unknown as BackupEncryption) : null,
      content: encrypted ? undefined : (json.content as unknown as BackupContent),
      data: encrypted ? (json.data as string) : undefined,
    },
  };
}

export type OpenedBackup =
  | { ok: true; content: BackupContent }
  | { ok: false; reason: "wrong-password" | "damaged" | "too-big" };

/** Decrypts (if needed) and checks the content. `isWrongPassword` tells a wrong password from other errors. */
export async function openBackup(
  envelope: BackupEnvelope,
  password: string | null,
  crypto: BackupCrypto | null,
  isWrongPassword: (error: unknown) => boolean,
  /** Ran out of memory decrypting: the file isn't damaged, the phone needs more memory free. */
  isTooBig: (error: unknown) => boolean = () => false,
): Promise<OpenedBackup> {
  let raw: unknown = envelope.content;
  if (envelope.encryption) {
    if (!crypto || password === null) return { ok: false, reason: "wrong-password" };
    const { salt, iterations, nonce } = envelope.encryption;
    try {
      const key = await crypto.deriveKey(password, salt, iterations);
      raw = JSON.parse(await crypto.decrypt(envelope.data ?? "", key, nonce));
    } catch (error) {
      return { ok: false, reason: isWrongPassword(error) ? "wrong-password" : isTooBig(error) ? "too-big" : "damaged" };
    }
  }
  const content = cleanContent(raw);
  return content ? { ok: true, content } : { ok: false, reason: "damaged" };
}

const IMAGE_NAME = /^img-[\w-]+\.jpg$/;

/**
 * Keeps only well-formed entries, so a damaged or hand-edited file can't put bad data in the app. Returns null
 * when the content isn't a backup's content at all.
 */
export function cleanContent(raw: unknown): BackupContent | null {
  if (!isObject(raw)) return null;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObject) : []);
  const notes = list(raw.notes)
    .filter((n) => isText(n.id) && n.id && isText(n.title) && isText(n.content) && isTime(n.created_at))
    .map((n) => ({ id: n.id as string, title: n.title as string, content: n.content as string, created_at: n.created_at as number }));
  const memories = list(raw.memories)
    .filter((m) => isText(m.id) && m.id && isText(m.content) && isTime(m.created_at))
    .map((m) => ({ id: m.id as string, content: m.content as string, created_at: m.created_at as number }));
  const conversations = list(raw.conversations)
    .filter((c) => isText(c.id) && c.id && isText(c.title) && isTime(c.createdAt) && isTime(c.updatedAt))
    .map((c) => ({ id: c.id as string, title: c.title as string, createdAt: c.createdAt as number, updatedAt: c.updatedAt as number }));
  const chatIds = new Set(conversations.map((c) => c.id));
  const images: Record<string, string> = {};
  if (isObject(raw.images)) {
    for (const [name, data] of Object.entries(raw.images)) {
      if (IMAGE_NAME.test(name) && isText(data) && data) images[name] = data;
    }
  }
  const messages = list(raw.messages)
    .filter(
      (m) =>
        isText(m.id) &&
        m.id &&
        isText(m.conversationId) &&
        chatIds.has(m.conversationId) &&
        // The app never saves system messages in chats; one from a file would reach the model as an instruction.
        (m.role === "user" || m.role === "assistant") &&
        isText(m.content) &&
        isTime(m.createdAt),
    )
    .map((m) => cleanMessage(m, images));
  const s = isObject(raw.settings) ? raw.settings : {};
  const settings: BackupSettings = {};
  for (const key of ["webSearchEnabled", "voiceEnabled", "showTechnicalDetails"] as const) {
    if (typeof s[key] === "boolean") settings[key] = s[key] as boolean;
  }
  return { notes, memories, conversations, messages, images, settings };
}

const INCOMPLETE = new Set(["stopped", "repeating", "cut-off"]);

/**
 * Only the fields a chat message has, each of the right type. Chat draws `thinking` and `links` with array methods,
 * so a string there from a damaged file made the chat close every time it was opened (found reviewing 0.15.0).
 */
function cleanMessage(m: Record<string, unknown>, images: Record<string, string>): BackupMessage {
  const message: BackupMessage = {
    id: m.id as string,
    conversationId: m.conversationId as string,
    role: m.role as "user" | "assistant",
    content: m.content as string,
    createdAt: m.createdAt as number,
  };
  if (isText(m.imageFile) && m.imageFile in images) message.imageFile = m.imageFile;
  if (Array.isArray(m.thinking) && m.thinking.every(isText)) message.thinking = m.thinking as string[];
  if (m.tokensPerSecond === null || isTime(m.tokensPerSecond)) message.tokensPerSecond = m.tokensPerSecond as number | null;
  if (isText(m.incomplete) && INCOMPLETE.has(m.incomplete)) message.incomplete = m.incomplete as BackupMessage["incomplete"];
  if (Array.isArray(m.links)) {
    const links = m.links
      .filter(isObject)
      .filter((l) => isText(l.label) && isText(l.url) && (l.kind === undefined || l.kind === "web"))
      .map((l) => ({ label: l.label as string, url: l.url as string, ...(l.kind === "web" ? { kind: "web" as const } : {}) }));
    if (links.length > 0) message.links = links;
  }
  return message;
}

/** What a restore adds or replaces. "add" skips anything already here (same id), so restoring twice is safe. */
export function planRestore(
  content: BackupContent,
  mode: "add" | "replace",
  existing: { noteIds: Set<string>; memoryIds: Set<string>; conversationIds: Set<string> },
): BackupContent {
  if (mode === "replace") return content;
  const conversations = content.conversations.filter((c) => !existing.conversationIds.has(c.id));
  const added = new Set(conversations.map((c) => c.id));
  const messages = content.messages.filter((m) => m.conversationId !== undefined && added.has(m.conversationId));
  const usedImages = new Set(messages.map((m) => m.imageFile).filter(isText));
  return {
    notes: content.notes.filter((n) => !existing.noteIds.has(n.id)),
    memories: content.memories.filter((m) => !existing.memoryIds.has(m.id)),
    conversations,
    messages,
    images: Object.fromEntries(Object.entries(content.images).filter(([name]) => usedImages.has(name))),
    settings: content.settings,
  };
}

/** No date in it: the same file gets a new copy each time you back up. */
export const BACKUP_FILE_NAME = "OfflineMate backup.json";

/** "3 notes, 2 memories and 1 chat" (or "nothing"). */
export function describeSummary(s: BackupSummary): string {
  const part = (n: number, one: string, many: string) => (n > 0 ? `${n} ${n === 1 ? one : many}` : null);
  const parts = [
    part(s.notes, "note", "notes"),
    part(s.memories, "memory", "memories"),
    part(s.chats, "chat", "chats"),
    part(s.photos, "photo", "photos"),
  ].filter((p): p is string => p !== null);
  if (parts.length === 0) return "nothing";
  if (parts.length === 1) return parts[0]!;
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Weekly backups: due a week after the last one that worked (or straight away if there was none). */
export function autoBackupDue(lastSuccessAt: number | null, now: number): boolean {
  return lastSuccessAt === null || now - lastSuccessAt >= WEEK_MS || now < lastSuccessAt;
}
