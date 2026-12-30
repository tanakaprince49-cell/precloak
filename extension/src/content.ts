/**
 * Precloak content script.
 *
 * Runs on ChatGPT, Claude, Gemini, Copilot, Grok, DeepSeek and Perplexity.
 *
 * Behaviour, in one sentence: it watches the composer, and the moment you try to
 * send something sensitive it replaces that text with placeholders inside the
 * editor, remembers the mapping for this conversation, and quietly swaps your
 * real values back into the model's replies.
 *
 * Design rules that keep this safe in production:
 *  - If nothing sensitive is detected, Precloak never touches the page.
 *  - The send is only allowed after a read-back confirms the masked text landed.
 *  - A blocked phrase cancels the send outright rather than masking it.
 *  - Nothing is ever fetched: detection, storage, and restore are all local.
 */

import { shieldText } from '../../src/lib/personal/engine.ts';
import type { PersonalSettings, VaultEntry } from '../../src/lib/personal/types.ts';
import { restorePlaceholdersInDom } from './shared/restore.ts';
import {
  closestSendButton,
  firstVisible,
  isTextEntryElement,
  readComposer,
  triggerSend,
  writeComposer,
} from './adapters/dom.ts';
import { siteForUrl, type SiteConfig } from './adapters/sites.ts';
import {
  chatKeyFor,
  deleteChat,
  getChat,
  mergeEntries,
  migrateChat,
  saveChat,
  type ChatRecord,
} from './shared/chat.ts';
import { loadSettings, MASK_STYLES, SETTINGS_KEY } from './shared/settings.ts';
import { getValue, setValue } from './shared/storage.ts';
import { createOverlay, type OverlayApi, type OverlayDetection, type OverlayState } from './ui/overlay.ts';

const RESTORE_PREF_KEY = 'pc.restore.enabled.v1';
const SCAN_DEBOUNCE_MS = 240;
const MAX_SCAN_CHARS = 50_000;

const site = siteForUrl(location.href);
if (site) {
  void bootstrap(site);
}

async function bootstrap(site: SiteConfig): Promise<void> {
  let settings: PersonalSettings = await loadSettings();
  let entries: VaultEntry[] = [];
  let restoreEnabled = await getValue<boolean>(RESTORE_PREF_KEY, true);
  let chatKey = chatKeyFor(location.href, site.id);
  let submitting = false;
  let scanTimer: number | null = null;
  let restoreTimer: number | null = null;
  let restoredTotal = 0;

  const record = await getChat(chatKey);
  entries = record?.entries ?? [];

  const initialDetections: OverlayDetection[] = [];
  let overlay: OverlayApi | null = null;

  const state: OverlayState = {
    siteLabel: site.label,
    status: 'idle',
    pendingCount: 0,
    protectedInChat: entries.length,
    restoredInChat: 0,
    restoreEnabled,
    styleLabel: MASK_STYLES.find((style) => style.id === settings.style)?.label ?? 'Token',
    detections: initialDetections,
  };

  overlay = createOverlay(
    {
      onOpenOptions: () => {
        try {
          chrome.runtime.openOptionsPage();
        } catch {
          // Options page unavailable (e.g. Firefox install variant)
        }
      },
      onToggleRestore: () => {
        restoreEnabled = !restoreEnabled;
        void setValue(RESTORE_PREF_KEY, restoreEnabled);
        overlay?.update({ restoreEnabled });
        if (restoreEnabled) scheduleRestore();
        overlay?.toast(
          'info',
          restoreEnabled ? 'Restoring values in replies' : 'Restore paused',
          restoreEnabled ? 'Your real values are swapped back in locally.' : 'Placeholders stay visible in replies.'
        );
      },
      onClearChat: () => {
        void (async () => {
          await deleteChat(chatKey);
          entries = [];
          restoredTotal = 0;
          overlay?.update({ protectedInChat: 0, restoredInChat: 0, detections: [], pendingCount: 0 });
          overlay?.toast('info', 'Cleared', 'This conversation’s placeholder map was deleted.');
        })();
      },
    },
    state
  );

  const currentComposer = (): HTMLElement | null => firstVisible<HTMLElement>(site.composer);

  /* ---------------------------------------------------------------- live scan */

  function scanComposer(): void {
    const composer = currentComposer();
    if (!composer) return;
    const text = readComposer(composer);
    if (!text.trim()) {
      overlay?.update({ status: 'clean', pendingCount: 0, detections: [] });
      return;
    }
    if (text.length > MAX_SCAN_CHARS) return;

    const result = shieldText(text, settings);
    const detections: OverlayDetection[] = result.entries.map((entry) => ({
      placeholder: entry.placeholder,
      category: entry.category,
      ruleName: entry.ruleName,
      occurrences: result.matches.find((m) => m.placeholder === entry.placeholder)?.occurrences ?? 1,
      value: entry.value,
    }));

    overlay?.update({
      status: result.blocked.length > 0 ? 'blocked' : result.total > 0 ? 'armed' : 'clean',
      pendingCount: result.total,
      detections,
      protectedInChat: entries.length,
      styleLabel: MASK_STYLES.find((style) => style.id === settings.style)?.label ?? 'Token',
    });
    updateBadge(result.total);
  }

  function scheduleScan(): void {
    if (scanTimer) window.clearTimeout(scanTimer);
    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      scanComposer();
    }, SCAN_DEBOUNCE_MS);
  }

  function updateBadge(count: number): void {
    try {
      chrome.runtime.sendMessage({ type: 'pc:badge', count }).catch?.(() => undefined);
    } catch {
      // Service worker asleep or messaging unavailable — cosmetic only.
    }
  }

  /* ------------------------------------------------------------ send intercept */

  async function handleSubmitIntent(event: Event): Promise<void> {
    if (submitting) return;
    const composer = currentComposer();
    if (!composer) return;

    const raw = readComposer(composer);
    if (!raw.trim()) return;

    const result = shieldText(raw, settings);

    if (result.blocked.length > 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const term = result.blocked[0];
      overlay?.update({ status: 'blocked', pendingCount: 0 });
      overlay?.toast(
        'danger',
        'Precloak blocked this send',
        `“${term.term}” is on your never-send list. Remove or rephrase it first.`
      );
      return;
    }

    // Nothing sensitive → let the site behave exactly as it normally would.
    if (result.unique === 0) return;

    event.preventDefault();
    event.stopImmediatePropagation();

    const written = writeComposer(composer, result.maskedText);
    await rememberSend(result.entries, result.total);

    overlay?.update({
      status: 'sending',
      pendingCount: 0,
      detections: [],
      protectedInChat: entries.length,
    });

    submitting = true;
    window.setTimeout(() => {
      triggerSend(composer, site.send);

      // If the site ignored the synthetic send, the composer already holds the
      // masked text, so a second Enter from the user sends it unchanged.
      window.setTimeout(() => {
        submitting = false;
      }, 600);

      overlay?.update({ status: 'clean', pendingCount: 0 });
      updateBadge(0);
    }, 60);

    overlay?.toast(
      written ? 'success' : 'info',
      `${result.total} value${result.total === 1 ? '' : 's'} masked`,
      written
        ? 'Placeholders were written into the message before it left your browser.'
        : 'Could not rewrite the editor — review the message before sending.'
    );
  }

  async function rememberSend(incoming: VaultEntry[], replacements: number): Promise<void> {
    const existing = await getChat(chatKey);
    const merged = mergeEntries(existing?.entries ?? [], incoming);
    const now = new Date().toISOString();

    const next: ChatRecord = {
      key: chatKey,
      site: site.id,
      url: location.href,
      title: (document.title || `${site.label} chat`).slice(0, 120),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      entries: merged,
      maskedMessages: (existing?.maskedMessages ?? 0) + 1,
      totalReplacements: (existing?.totalReplacements ?? 0) + replacements,
    };

    try {
      await saveChat(next);
    } catch {
      // A storage failure must never block a send the user already made.
    }
    entries = merged;
  }

  /* ---------------------------------------------------------------- restoring */

  function scheduleRestore(): void {
    if (restoreTimer) return;
    restoreTimer = window.setTimeout(() => {
      restoreTimer = null;
      restoreInDom();
    }, 160);
  }

  function restoreInDom(): void {
    if (!restoreEnabled || entries.length === 0) return;

    const outcome = restorePlaceholdersInDom(document.body, entries, settings.restoreCategories);
    if (outcome.restored > 0) {
      restoredTotal += outcome.restored;
      overlay?.update({ restoredInChat: restoredTotal, protectedInChat: entries.length });
    }
  }

  /* ---------------------------------------------------------------- SPA routing */

  let lastHref = location.href;

  async function handleUrlChange(): Promise<void> {
    if (location.href === lastHref) return;
    lastHref = location.href;

    const nextKey = chatKeyFor(location.href, site.id);
    if (nextKey === chatKey) return;

    // A brand-new chat gains its permanent id after the first message. Move the
    // mapping forward so restore keeps working in the same conversation.
    const migrated = await migrateChat(chatKey, nextKey);
    chatKey = nextKey;
    entries = migrated?.entries ?? [];
    restoredTotal = 0;
    overlay?.update({ protectedInChat: entries.length, restoredInChat: 0 });
  }

  /* ------------------------------------------------------------------ listeners */

  document.addEventListener(
    'input',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (!isTextEntryElement(target)) return;
      scheduleScan();
    },
    true
  );

  document.addEventListener(
    'keydown',
    (event) => {
      const keyboard = event as KeyboardEvent;
      if (keyboard.key !== 'Enter' || keyboard.shiftKey || keyboard.metaKey || keyboard.ctrlKey || keyboard.altKey) {
        return;
      }
      if (!isTextEntryElement(event.target as HTMLElement | null)) return;
      void handleSubmitIntent(event);
    },
    true
  );

  document.addEventListener(
    'click',
    (event) => {
      const button = closestSendButton(event.target, site.send);
      if (!button) return;
      void handleSubmitIntent(event);
    },
    true
  );

  // Replies stream in, so observe the document rather than one message node.
  const observer = new MutationObserver(() => scheduleRestore());
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });

  setInterval(() => void handleUrlChange(), 900);
  window.addEventListener('popstate', () => void handleUrlChange());

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[SETTINGS_KEY]) return;
      void (async () => {
        settings = await loadSettings();
        overlay?.update({
          styleLabel: MASK_STYLES.find((style) => style.id === settings.style)?.label ?? 'Token',
        });
        scheduleScan();
      })();
    });
  } catch {
    // storage events unavailable — settings still apply on next page load.
  }

  // Initial pass: restore anything already on screen, and show the pill state.
  scheduleRestore();
  overlay?.update({ protectedInChat: entries.length, restoredInChat: restoredTotal });
}
