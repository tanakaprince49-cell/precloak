/**
 * Service worker: badge, one-off setup, and vault housekeeping.
 *
 * Kept intentionally small — all masking happens in the content script so a
 * sleeping service worker can never delay or block a send.
 */

import { pruneChats, clearAllChats, listChats } from './shared/chat.ts';
import { defaultSettings, SETTINGS_KEY, loadSettings, saveSettings } from './shared/settings.ts';
import { getValue, setValue } from './shared/storage.ts';

const PRUNE_ALARM = 'pc:prune';
const INSTALLED_KEY = 'pc.installed.v1';

chrome.runtime.onInstalled.addListener((details) => {
  void (async () => {
    const installed = await getValue<boolean>(INSTALLED_KEY, false);
    if (!installed) {
      await saveSettings(defaultSettings());
      await setValue(INSTALLED_KEY, true);
    }
    await pruneChats();
    if (details.reason === 'install') {
      chrome.tabs.create({ url: chrome.runtime.getURL('options.html?welcome=1') });
    }
  })();

  chrome.alarms.create(PRUNE_ALARM, { periodInMinutes: 360, delayInMinutes: 5 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === PRUNE_ALARM) void pruneChats();
});

interface BadgeMessage {
  type: 'pc:badge';
  count: number;
}

interface ChatsMessage {
  type: 'pc:chats';
}

type InboundMessage = BadgeMessage | ChatsMessage;

chrome.runtime.onMessage.addListener((message: InboundMessage, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return undefined;

  if (message.type === 'pc:badge') {
    const tabId = sender.tab?.id;
    if (typeof tabId === 'number') {
      const count = Math.max(0, Math.min(99, Number(message.count) || 0));
      void chrome.action.setBadgeText({ tabId, text: count > 0 ? String(count) : '' });
      void chrome.action.setBadgeBackgroundColor({ tabId, color: count > 0 ? '#2563EB' : '#64748B' });
    }
    return undefined;
  }

  if (message.type === 'pc:chats') {
    void (async () => {
      const chats = await listChats();
      sendResponse({ chats });
    })();
    return true;
  }

  return undefined;
});

chrome.runtime.onStartup?.addListener(() => {
  void pruneChats();
});

/** Exposed for the options page's "erase everything" action. */
export async function eraseEverything(): Promise<void> {
  await clearAllChats();
  await saveSettings(defaultSettings());
  await setValue(SETTINGS_KEY, defaultSettings());
}
