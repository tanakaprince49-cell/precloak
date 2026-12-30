/**
 * Per-conversation vaults.
 *
 * A chat record holds the placeholder → real-value map for one conversation, so
 * a reply can be restored in place. Records are keyed by a normalised version of
 * the conversation URL: new chats share a key until the site assigns a real one,
 * at which point their entries are migrated forward by the content script.
 */

import type { DetectionCategory } from '../../../src/lib/precloak/types.ts';
import type { VaultEntry } from '../../../src/lib/personal/types.ts';
import { getAll, getValue, removeValue, setValue } from './storage.ts';

const CHAT_PREFIX = 'pc.chat.v1.';
const MAX_ENTRIES_PER_CHAT = 400;
const MAX_CHATS = 60;
const MAX_AGE_DAYS = 30;

export interface ChatRecord {
  key: string;
  site: string;
  url: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  entries: VaultEntry[];
  maskedMessages: number;
  totalReplacements: number;
}

/**
 * Normalises a conversation URL into a stable key.
 * chatgpt.com/c/<id> · claude.ai/chat/<id> · gemini.google.com/app/<id>
 */
export function chatKeyFor(href: string, site: string): string {
  let path = '/';
  try {
    path = new URL(href).pathname;
  } catch {
    path = href;
  }
  const segments = path.split('/').filter(Boolean);
  // Drop locale prefixes like /en, /en-US before the meaningful segment.
  while (segments.length > 0 && /^[a-z]{2}(-[A-Z]{2})?$/.test(segments[0])) {
    segments.shift();
  }
  const meaningful = segments.slice(0, 2).join('/');
  return `${site}:${meaningful || 'new'}`;
}

/** True when a chat key still points at the "new chat" placeholder. */
export function isNewChatKey(key: string): boolean {
  return key.endsWith(':new');
}

export function mergeEntries(existing: VaultEntry[], incoming: VaultEntry[]): VaultEntry[] {
  const seen = new Set(existing.map((entry) => entry.placeholder));
  const merged = [...existing];
  for (const entry of incoming) {
    if (!seen.has(entry.placeholder)) {
      merged.push(entry);
      seen.add(entry.placeholder);
    }
  }
  return merged.slice(-MAX_ENTRIES_PER_CHAT);
}

export async function getChat(key: string): Promise<ChatRecord | null> {
  return getValue<ChatRecord | null>(`${CHAT_PREFIX}${key}`, null);
}

export async function saveChat(record: ChatRecord): Promise<void> {
  await setValue(`${CHAT_PREFIX}${record.key}`, record);
}

export async function deleteChat(key: string): Promise<void> {
  await removeValue(`${CHAT_PREFIX}${key}`);
}

export async function listChats(): Promise<ChatRecord[]> {
  const all = await getAll();
  return Object.entries(all)
    .filter(([key]) => key.startsWith(CHAT_PREFIX))
    .map(([, value]) => value as ChatRecord)
    .filter((value) => value && typeof value === 'object' && Array.isArray(value.entries))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_CHATS);
}

export async function clearAllChats(): Promise<number> {
  const all = await getAll();
  const keys = Object.keys(all).filter((key) => key.startsWith(CHAT_PREFIX));
  await Promise.all(keys.map((key) => removeValue(key)));
  return keys.length;
}

/** Migrates a "new chat" record onto a real conversation id once one exists. */
export async function migrateChat(fromKey: string, toKey: string): Promise<ChatRecord | null> {
  if (fromKey === toKey) return getChat(toKey);
  const source = await getChat(fromKey);
  if (!source) return getChat(toKey);

  const target = await getChat(toKey);
  const record: ChatRecord = target
    ? {
        ...target,
        entries: mergeEntries(target.entries, source.entries),
        maskedMessages: target.maskedMessages + source.maskedMessages,
        totalReplacements: target.totalReplacements + source.totalReplacements,
      }
    : { ...source, key: toKey };

  await saveChat(record);
  await deleteChat(fromKey);
  return record;
}

export async function pruneChats(): Promise<number> {
  const chats = await listChats();
  const cutoff = Date.now() - MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  const stale = chats.filter((chat) => {
    const stamp = new Date(chat.updatedAt).getTime();
    return Number.isFinite(stamp) && stamp < cutoff;
  });
  await Promise.all(stale.map((chat) => deleteChat(chat.key)));
  return stale.length;
}

export function categoriesIn(entries: VaultEntry[]): DetectionCategory[] {
  return Array.from(new Set(entries.map((entry) => entry.category)));
}

export const CHAT_LIMITS = { MAX_ENTRIES_PER_CHAT, MAX_CHATS, MAX_AGE_DAYS } as const;
