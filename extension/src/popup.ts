/**
 * Toolbar popup: status for the current conversation, plus the two settings
 * people actually change mid-chat (masking style and restore).
 */

import { siteForUrl, SITES } from './adapters/sites.ts';
import { chatKeyFor, deleteChat, getChat, type ChatRecord } from './shared/chat.ts';
import { loadSettings, MASK_STYLES, saveSettings } from './shared/settings.ts';
import { getValue, setValue } from './shared/storage.ts';
import { el, formatTime } from './ui/dom.ts';
import type { MaskStyle } from '../../src/lib/personal/types.ts';

const RESTORE_PREF_KEY = 'pc.restore.enabled.v1';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

async function activeTab(): Promise<{ url?: string; title?: string } | null> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab ?? null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const version = $('version');
  version.textContent = `v${chrome.runtime.getManifest().version} · runs on your device`;

  const settings = await loadSettings();
  const restoreEnabled = await getValue<boolean>(RESTORE_PREF_KEY, true);
  const tab = await activeTab();
  const site = tab?.url ? siteForUrl(tab.url) : null;

  const siteBadge = $('siteBadge');
  const chatStat = $('chatStat');
  const chatHint = $('chatHint');
  const chatList = $('chatList');

  if (!site || !tab?.url) {
    siteBadge.textContent = 'inactive';
    siteBadge.className = 'badge off';
    chatStat.textContent = 'Not on a supported site';
    chatHint.textContent = `Open one of: ${SITES.map((s) => s.label).join(', ')}.`;
    $('statusCard').classList.add('unsupported');
  } else {
    siteBadge.textContent = site.label;
    siteBadge.className = 'badge ok';
    const key = chatKeyFor(tab.url, site.id);
    const record = await getChat(key);
    if (record && record.entries.length > 0) {
      chatStat.innerHTML = `<strong>${record.entries.length}</strong> value${
        record.entries.length === 1 ? '' : 's'
      } protected in this chat`;
      chatHint.textContent = `${record.maskedMessages} masked message${
        record.maskedMessages === 1 ? '' : 's'
      } · updated ${formatTime(record.updatedAt)}`;
    } else {
      chatStat.textContent = 'Nothing protected here yet';
      chatHint.textContent = 'Type a message — Precloak only intervenes when it finds sensitive data.';
    }
  }

  // Style selector
  const styleRow = $('styleRow');
  const styleHint = $('styleHint');
  const renderStyle = (current: MaskStyle) => {
    styleRow.textContent = '';
    for (const style of MASK_STYLES) {
      const button = el('button', {
        class: 'pill',
        type: 'button',
        text: style.label,
      });
      button.setAttribute('aria-pressed', String(current === style.id));
      button.addEventListener('click', () => {
        void (async () => {
          const next = await loadSettings();
          await saveSettings({ ...next, style: style.id });
          renderStyle(style.id);
        })();
      });
      styleRow.appendChild(button);
    }
    const active = MASK_STYLES.find((style) => style.id === current);
    styleHint.textContent = active ? `Looks like ${active.sample}` : '';
  };
  renderStyle(settings.style);

  // Restore toggle
  const restoreSwitch = $('restoreSwitch') as HTMLButtonElement;
  const paintRestore = (on: boolean) => {
    restoreSwitch.dataset.on = String(on);
    restoreSwitch.setAttribute('aria-checked', String(on));
  };
  paintRestore(restoreEnabled);
  restoreSwitch.addEventListener('click', () => {
    void (async () => {
      const next = !(await getValue<boolean>(RESTORE_PREF_KEY, true));
      await setValue(RESTORE_PREF_KEY, next);
      paintRestore(next);
    })();
  });

  // Recent conversations across sites
  const chatsResponse = await new Promise<{ chats?: ChatRecord[] }>((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: 'pc:chats' }, (response) => resolve(response ?? {}));
    } catch {
      resolve({});
    }
  });

  const chats = chatsResponse.chats ?? [];
  chatList.textContent = '';
  if (chats.length === 0) {
    chatList.appendChild(el('p', { class: 'empty', text: 'No protected conversations yet.' }));
  } else {
    for (const chat of chats.slice(0, 5)) {
      const row = el('div', { class: 'chat' });
      row.appendChild(el('span', { class: 'title', text: chat.title || chat.key }));
      row.appendChild(
        el('span', { class: 'meta', text: `${chat.entries.length} · ${formatTime(chat.updatedAt)}` })
      );
      const remove = el('button', { type: 'button', text: '✕', title: 'Delete this conversation map' });
      remove.addEventListener('click', () => {
        void (async () => {
          await deleteChat(chat.key);
          row.remove();
        })();
      });
      row.appendChild(remove);
      chatList.appendChild(row);
    }
  }

  $('openOptions').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('openDocs').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('options.html#how') });
  });
}

void main();
