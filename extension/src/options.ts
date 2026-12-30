/**
 * Options page: the full rule set, with auto-save and no "save" button to forget.
 */

import { CATEGORY_CATALOG, isSecretCategory } from '../../src/lib/precloak/patterns.ts';
import { RESTORABLE_CATEGORIES } from '../../src/lib/personal/types.ts';
import type { DetectionCategory, PhoneRegion } from '../../src/lib/precloak/types.ts';
import type { MaskStyle, PersonalSettings } from '../../src/lib/personal/types.ts';
import { SITES } from './adapters/sites.ts';
import { clearAllChats, listChats } from './shared/chat.ts';
import { loadSettings, MASK_STYLES, saveSettings, defaultSettings } from './shared/settings.ts';
import { clearAll, footprintBytes } from './shared/storage.ts';
import { debounce, el } from './ui/dom.ts';

const STYLE_BLURBS: Record<MaskStyle, string> = {
  token: 'Explicit placeholders. You can see exactly what was removed.',
  surrogate: 'Realistic stand-ins from reserved example domains, so the model reads natural text.',
  redact: 'Visible blackout bars. Best for screenshots and screen shares.',
};

const PHONE_REGIONS: Array<{ id: PhoneRegion; label: string }> = [
  { id: 'ALL', label: 'Any format' },
  { id: 'US', label: 'US / CA' },
  { id: 'UK', label: 'UK' },
  { id: 'INTL', label: 'International' },
];

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

let settings: PersonalSettings = defaultSettings();

function paintSaved(): void {
  const badge = $('saveBadge');
  badge.textContent = 'saved';
  badge.className = 'badge ok';
}

const persist = debounce(async () => {
  await saveSettings(settings);
  paintSaved();
  void paintFootprint();
}, 350);

function touch(): void {
  const badge = $('saveBadge');
  badge.textContent = 'saving…';
  badge.className = 'badge off';
  persist();
}

async function paintFootprint(): Promise<void> {
  const bytes = await footprintBytes();
  const chats = await listChats();
  const entries = chats.reduce((sum, chat) => sum + chat.entries.length, 0);
  $('footprint').textContent =
    `${(bytes / 1024).toFixed(1)} KB · ${chats.length} conversation map${chats.length === 1 ? '' : 's'} · ` +
    `${entries} protected value${entries === 1 ? '' : 's'}`;
}

function renderStyles(): void {
  const row = $('styleRow');
  row.textContent = '';
  for (const style of MASK_STYLES) {
    const card = el('button', { class: 'styleCard', type: 'button' }) as HTMLButtonElement;
    card.setAttribute('aria-pressed', String(settings.style === style.id));
    card.append(
      el('span', { class: 'name', text: style.label }),
      el('span', { class: 'sample', text: style.sample }),
      el('span', { class: 'blurb', text: STYLE_BLURBS[style.id] })
    );
    card.addEventListener('click', () => {
      settings = { ...settings, style: style.id };
      renderStyles();
      touch();
    });
    row.appendChild(card);
  }
}

function renderCategories(): void {
  const grid = $('categoryGrid');
  grid.textContent = '';
  for (const meta of CATEGORY_CATALOG) {
    const enabled = settings.rules.enabledCategories[meta.id] !== false;
    const row = el('div', { class: 'catRow' });
    row.dataset.on = String(enabled);

    const grow = el('div', { class: 'grow' }, [
      el('span', { class: 'name', text: meta.label }),
      el('span', { class: 'desc', text: meta.description }),
      el('span', { class: 'ex', text: meta.examples[0] ?? '' }),
    ]);

    const toggle = el('button', { class: 'switch', type: 'button' }) as HTMLButtonElement;
    toggle.dataset.on = String(enabled);
    toggle.setAttribute('aria-label', meta.label);
    toggle.addEventListener('click', () => {
      const next = !(settings.rules.enabledCategories[meta.id] !== false);
      settings = {
        ...settings,
        rules: {
          ...settings.rules,
          enabledCategories: { ...settings.rules.enabledCategories, [meta.id]: next },
        },
      };
      renderCategories();
      touch();
    });

    row.append(grow, toggle);
    grid.appendChild(row);
  }
}

function renderPhone(): void {
  const row = $('phoneRow');
  row.textContent = '';
  for (const region of PHONE_REGIONS) {
    const button = el('button', { class: 'pill', type: 'button', text: region.label });
    button.setAttribute('aria-pressed', String(settings.rules.phoneRegion === region.id));
    button.addEventListener('click', () => {
      settings = { ...settings, rules: { ...settings.rules, phoneRegion: region.id } };
      renderPhone();
      touch();
    });
    row.appendChild(button);
  }
}

function renderRestore(): void {
  const grid = $('restoreGrid');
  grid.textContent = '';
  for (const category of RESTORABLE_CATEGORIES) {
    const meta = CATEGORY_CATALOG.find((item) => item.id === category);
    const enabled = settings.restoreCategories.includes(category);
    const row = el('div', { class: 'catRow' });
    row.dataset.on = String(enabled);
    row.append(
      el('div', { class: 'grow' }, [
        el('span', { class: 'name', text: meta?.label ?? category }),
        el('span', { class: 'desc', text: enabled ? 'Real values are put back in replies.' : 'Stays a placeholder in replies.' }),
      ])
    );
    const toggle = el('button', { class: 'switch', type: 'button' }) as HTMLButtonElement;
    toggle.dataset.on = String(enabled);
    toggle.setAttribute('aria-label', meta?.label ?? category);
    toggle.addEventListener('click', () => {
      const next = settings.restoreCategories.includes(category)
        ? settings.restoreCategories.filter((item) => item !== category)
        : [...settings.restoreCategories, category];
      settings = { ...settings, restoreCategories: next as DetectionCategory[] };
      renderRestore();
      touch();
    });
    row.appendChild(toggle);
    grid.appendChild(row);
  }

  const locked = el('div', { class: 'catRow' }, [
    el('div', { class: 'grow' }, [
      el('span', { class: 'name', text: 'Secrets (locked)' }),
      el('span', {
        class: 'desc',
        text: 'API keys, tokens, passwords, and private keys are never restored by any setting.',
      }),
    ]),
  ]);
  grid.appendChild(locked);
}

function bindTerms(id: 'names' | 'identifiers' | 'customTerms' | 'blocklist', minLength: number): void {
  const area = $(id) as HTMLTextAreaElement;
  area.value = settings.rules[id].join('\n');
  area.addEventListener('input', () => {
    const values = area.value
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length >= minLength)
      .slice(0, 200);
    settings = { ...settings, rules: { ...settings.rules, [id]: values } };
    touch();
  });
}

function renderSites(): void {
  const list = $('siteList');
  list.textContent = '';
  for (const site of SITES) {
    list.appendChild(
      el('span', { class: 'siteChip' }, [el('span', { class: 'dot' }), el('span', { text: site.label })])
    );
  }
}

function bindData(): void {
  $('exportBtn').addEventListener('click', () => {
    void (async () => {
      const payload = { version: chrome.runtime.getManifest().version, exportedAt: new Date().toISOString(), settings };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = el('a', { href: url, download: 'precloak-settings.json' } as Partial<HTMLAnchorElement>);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    })();
  });

  const fileInput = $('importFile') as HTMLInputElement;
  $('importBtn').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    void (async () => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as { settings?: Partial<PersonalSettings> };
        const { sanitizeSettings } = await import('./shared/settings.ts');
        settings = sanitizeSettings(parsed.settings);
        await saveSettings(settings);
        renderAll();
        paintSaved();
        void paintFootprint();
      } catch {
        $('wipeHint').textContent = 'That file could not be read as Precloak settings.';
      } finally {
        fileInput.value = '';
      }
    })();
  });

  const wipe = $('wipeBtn') as HTMLButtonElement;
  let armed = false;
  wipe.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      wipe.textContent = 'Tap again to erase';
      window.setTimeout(() => {
        armed = false;
        wipe.textContent = 'Erase everything';
      }, 4000);
      return;
    }
    void (async () => {
      await clearAllChats();
      await clearAll();
      settings = defaultSettings();
      await saveSettings(settings);
      renderAll();
      void paintFootprint();
      armed = false;
      wipe.textContent = 'Erase everything';
      $('wipeHint').textContent = 'All placeholders, mappings, and rules were deleted from this browser.';
    })();
  });
}

function renderAll(): void {
  renderStyles();
  renderCategories();
  renderPhone();
  renderRestore();
  bindTerms('names', 2);
  bindTerms('identifiers', 3);
  bindTerms('customTerms', 2);
  bindTerms('blocklist', 2);
}

async function main(): Promise<void> {
  settings = await loadSettings();
  $('version').textContent = `v${chrome.runtime.getManifest().version} · runs entirely on this device`;
  $('buildStamp').textContent = `Manifest V3 · ${SITES.length} sites`;
  renderAll();
  renderSites();
  bindData();
  void paintFootprint();
  paintSaved();
}

void main();
