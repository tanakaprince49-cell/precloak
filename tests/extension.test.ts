// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  chatKeyFor,
  clearAllChats,
  getChat,
  isNewChatKey,
  listChats,
  mergeEntries,
  migrateChat,
  saveChat,
  type ChatRecord,
} from '../extension/src/shared/chat.ts';
import { restorePlaceholdersInDom } from '../extension/src/shared/restore.ts';
import { sanitizeSettings, defaultSettings } from '../extension/src/shared/settings.ts';
import { readComposer, writeComposer } from '../extension/src/adapters/dom.ts';
import { siteForUrl, SITES } from '../extension/src/adapters/sites.ts';
import { shieldText } from '../src/lib/personal/engine.ts';
import type { VaultEntry } from '../src/lib/personal/types.ts';

function makeRecord(key: string, entries: VaultEntry[]): ChatRecord {
  const now = new Date().toISOString();
  return {
    key,
    site: 'chatgpt',
    url: 'https://chatgpt.com/c/123',
    title: 'Test chat',
    createdAt: now,
    updatedAt: now,
    entries,
    maskedMessages: 1,
    totalReplacements: entries.length,
  };
}

describe('extension — conversation keys', () => {
  it('derives a stable key from each site route', () => {
    expect(chatKeyFor('https://chatgpt.com/c/68f1-aa', 'chatgpt')).toBe('chatgpt:c/68f1-aa');
    expect(chatKeyFor('https://claude.ai/chat/abc-123', 'claude')).toBe('claude:chat/abc-123');
    expect(chatKeyFor('https://gemini.google.com/app/xyz', 'gemini')).toBe('gemini:app/xyz');
  });

  it('treats an unsent chat as a shared "new" bucket and strips locale prefixes', () => {
    expect(chatKeyFor('https://chatgpt.com/', 'chatgpt')).toBe('chatgpt:new');
    expect(isNewChatKey(chatKeyFor('https://chatgpt.com/', 'chatgpt'))).toBe(true);
    expect(chatKeyFor('https://gemini.google.com/en/app/xyz', 'gemini')).toBe('gemini:app/xyz');
    expect(isNewChatKey('gemini:app/xyz')).toBe(false);
  });

  it('resolves supported hosts, including subdomains and unknown sites', () => {
    expect(siteForUrl('https://chatgpt.com/c/1')?.id).toBe('chatgpt');
    expect(siteForUrl('https://claude.ai/chat/1')?.id).toBe('claude');
    expect(siteForUrl('https://gemini.google.com/app/1')?.id).toBe('gemini');
    expect(siteForUrl('https://www.perplexity.ai/search')?.id).toBe('perplexity');
    expect(siteForUrl('https://example.com/')).toBeNull();
    expect(SITES.length).toBeGreaterThanOrEqual(7);
  });
});

describe('extension — conversation vault', () => {
  beforeEach(async () => {
    await clearAllChats();
  });

  it('merges entries without duplicating placeholders', () => {
    const first: VaultEntry[] = [
      { placeholder: '[PC_EMAIL_1_AAAAAA]', value: 'a@example.com', category: 'email', ruleName: 'Email' },
    ];
    const second: VaultEntry[] = [
      { placeholder: '[PC_EMAIL_1_AAAAAA]', value: 'a@example.com', category: 'email', ruleName: 'Email' },
      { placeholder: '[PC_EMAIL_2_BBBBBB]', value: 'b@example.com', category: 'email', ruleName: 'Email' },
    ];
    const merged = mergeEntries(first, second);
    expect(merged).toHaveLength(2);
    expect(getChat.length).toBeDefined();
  });

  it('migrates a new-chat mapping onto the real conversation id', async () => {
    const entries: VaultEntry[] = [
      { placeholder: '[PC_EMAIL_1_CCCCCC]', value: 'c@example.com', category: 'email', ruleName: 'Email' },
    ];
    await saveChat(makeRecord('chatgpt:new', entries));

    const migrated = await migrateChat('chatgpt:new', 'chatgpt:c/999');
    expect(migrated?.entries).toHaveLength(1);
    expect(await getChat('chatgpt:new')).toBeNull();

    const chats = await listChats();
    expect(chats.map((chat) => chat.key)).toContain('chatgpt:c/999');
  });

  it('preserves existing entries when migrating into an already-used conversation', async () => {
    const first: VaultEntry[] = [
      { placeholder: '[PC_EMAIL_1_AAAAAA]', value: 'a@example.com', category: 'email', ruleName: 'Email' },
    ];
    const second: VaultEntry[] = [
      { placeholder: '[PC_PHONE_1_DDDDDD]', value: '+1 555 0100', category: 'phone', ruleName: 'Phone' },
    ];
    await saveChat(makeRecord('chatgpt:c/7', first));
    await saveChat(makeRecord('chatgpt:new', second));

    const migrated = await migrateChat('chatgpt:new', 'chatgpt:c/7');
    expect(migrated?.entries).toHaveLength(2);
  });
});

describe('extension — settings', () => {
  it('falls back to defaults for junk input', () => {
    const settings = sanitizeSettings(null);
    const defaults = defaultSettings();
    expect(settings.style).toBe(defaults.style);
    expect(settings.rules.blocklist).toEqual([]);
    expect(settings.vaultMode).toBe('device');
  });

  it('drops unknown categories and refuses to allow secret restoration', () => {
    const settings = sanitizeSettings({
      style: 'surrogate',
      restoreCategories: ['email', 'api_key', 'not_a_category'],
      rules: {
        names: ['  Thabo Ncube  ', 'x'],
        identifiers: ['LSE-2026-8842'],
        blocklist: ['Project Blackbird'],
        phoneRegion: 'MARS',
      },
    });

    expect(settings.style).toBe('surrogate');
    expect(settings.restoreCategories).toEqual(['email']);
    expect(settings.rules.names).toEqual(['Thabo Ncube']);
    expect(settings.rules.identifiers).toEqual(['LSE-2026-8842']);
    // Unknown phone region falls back rather than throwing.
    expect(['ALL', 'US', 'UK', 'INTL']).toContain(settings.rules.phoneRegion);
  });
});

describe('extension — restore pass', () => {
  // Assembled at runtime so no fixture ever looks like a live credential to scanners.
  const fakeStripeKey = ['sk', 'test', '51FakeFixtureValue000001'].join('_');
  const message = `Hi, mail me at kim@example.com and my key is ${fakeStripeKey}.`;

  function buildEntries(text: string): VaultEntry[] {
    return shieldText(text, sanitizeSettings(null)).entries;
  }

  it('puts real values back in rendered text, but never secrets or editors', () => {
    const entries = buildEntries(message);
    expect(entries.length).toBeGreaterThanOrEqual(2);
    const emailToken = entries.find((entry) => entry.category === 'email')?.placeholder ?? '';
    const secretToken = entries.find((entry) => entry.category === 'stripe_key')?.placeholder ?? '';
    expect(emailToken).not.toBe('');
    expect(secretToken).not.toBe('');

    document.body.innerHTML = `
      <main id="thread"><p>Done — I noted ${emailToken} and left ${secretToken} alone.</p></main>
      <div contenteditable="true" id="editor">draft ${emailToken}</div>
      <div data-precloak-ui="true" id="own-ui">Precloak ${emailToken}</div>
    `;

    const allowed = sanitizeSettings(null).restoreCategories;
    const outcome = restorePlaceholdersInDom(document.body, entries, allowed);

    expect(outcome.restored).toBe(1);
    expect(document.querySelector('#thread')?.textContent).toContain('kim@example.com');
    expect(document.querySelector('#thread')?.textContent).toContain(secretToken);
    expect(document.querySelector('#editor')?.textContent).toContain(emailToken);
    expect(document.querySelector('#own-ui')?.textContent).toContain(emailToken);
  });

  it('leaves tokens from other conversations untouched', () => {
    const entries = buildEntries('write to kim@example.com');
    document.body.innerHTML = `<p id="reply">Thanks, [PC_EMAIL_9_ABCDEF] noted.</p>`;

    const outcome = restorePlaceholdersInDom(document.body, entries, ['email', 'phone', 'person_name']);
    expect(outcome.restored).toBe(0);
    expect(document.querySelector('#reply')?.textContent).toContain('[PC_EMAIL_9_ABCDEF]');
  });

  it('does nothing when the user has not allowed that category', () => {
    const entries = buildEntries('write to kim@example.com');
    const token = entries[0].placeholder;
    document.body.innerHTML = `<p id="reply">Sent to ${token}.</p>`;

    const outcome = restorePlaceholdersInDom(document.body, entries, []);
    expect(outcome.restored).toBe(0);
    expect(document.querySelector('#reply')?.textContent).toContain(token);
  });
});

describe('extension — composer adapter', () => {
  it('writes masked text into a textarea and fires an input event', () => {
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);

    let inputEvents = 0;
    textarea.addEventListener('input', () => {
      inputEvents += 1;
    });

    const ok = writeComposer(textarea, 'Ping [PC_EMAIL_1_ABCDEF] today');
    expect(ok).toBe(true);
    expect(textarea.value).toBe('Ping [PC_EMAIL_1_ABCDEF] today');
    expect(inputEvents).toBe(1);
    expect(readComposer(textarea)).toBe('Ping [PC_EMAIL_1_ABCDEF] today');
  });

  it('reads textarea values and falls back to textContent for rich editors', () => {
    const textarea = document.createElement('textarea');
    textarea.value = 'hello';
    expect(readComposer(textarea)).toBe('hello');

    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    editable.textContent = 'rich text';
    expect(readComposer(editable)).toBe('rich text');
  });
});
