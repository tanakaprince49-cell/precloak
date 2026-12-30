/**
 * Floating Precloak UI injected into the page.
 *
 * Rendered inside a closed-off Shadow DOM so no site stylesheet can bleed in and
 * no page script can read our state — and so the restore pass can never rewrite
 * our own labels.
 */

import { isSecretCategory } from '../../../src/lib/precloak/patterns.ts';
import type { DetectionCategory } from '../../../src/lib/precloak/types.ts';
import { el } from './dom.ts';

export type OverlayStatus = 'idle' | 'clean' | 'armed' | 'blocked' | 'sending';

export interface OverlayDetection {
  placeholder: string;
  category: string;
  ruleName: string;
  occurrences: number;
  value: string;
}

export interface OverlayState {
  siteLabel: string;
  status: OverlayStatus;
  pendingCount: number;
  protectedInChat: number;
  restoredInChat: number;
  restoreEnabled: boolean;
  styleLabel: string;
  detections: OverlayDetection[];
}

export interface OverlayHandlers {
  onOpenOptions: () => void;
  onToggleRestore: () => void;
  onClearChat: () => void;
}

export interface OverlayApi {
  update(patch: Partial<OverlayState>): void;
  toast(tone: 'info' | 'success' | 'danger', title: string, body?: string): void;
  destroy(): void;
}

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
.wrap { position: fixed; left: 16px; bottom: 96px; z-index: 2147483000; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.pill {
  display: inline-flex; align-items: center; gap: 8px; padding: 8px 12px 8px 10px;
  border-radius: 999px; cursor: pointer; border: 1px solid rgba(15,23,42,0.10);
  background: rgba(255,255,255,0.94); backdrop-filter: blur(14px);
  box-shadow: 0 8px 24px -12px rgba(15,42,108,0.45), inset 0 1px 0 #fff;
  transition: transform 140ms ease, box-shadow 140ms ease;
  color: #0b1528; font-size: 12.5px; font-weight: 600;
}
.pill:hover { transform: translateY(-1px); box-shadow: 0 12px 28px -14px rgba(15,42,108,0.5), inset 0 1px 0 #fff; }
.pill .dot { width: 7px; height: 7px; border-radius: 999px; background: #94a3b8; }
.pill.armed { border-color: rgba(37,99,235,0.35); }
.pill.armed .dot { background: #2563eb; }
.pill.blocked { border-color: rgba(220,38,38,0.4); background: rgba(254,242,242,0.96); }
.pill.blocked .dot { background: #dc2626; }
.pill.clean .dot { background: #10b981; }
.badge {
  display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px;
  padding: 0 5px; border-radius: 999px; background: #2563eb; color: #fff; font-size: 11px; font-weight: 700;
}
.pill.blocked .badge { background: #dc2626; }
.label { letter-spacing: -0.01em; }
.muted { color: #64748b; font-weight: 500; }

.panel {
  width: 320px; max-width: calc(100vw - 32px); border-radius: 16px; overflow: hidden;
  border: 1px solid rgba(15,23,42,0.09); background: rgba(255,255,255,0.98);
  backdrop-filter: blur(18px); box-shadow: 0 20px 48px -24px rgba(15,42,108,0.4), inset 0 1px 0 #fff;
  color: #0b1528;
}
.panel[hidden] { display: none; }
.head { display: flex; align-items: center; gap: 8px; padding: 12px 14px; border-bottom: 1px solid rgba(15,23,42,0.07); }
.head h1 { margin: 0; font-size: 13px; font-weight: 700; letter-spacing: -0.02em; }
.head .site { font-size: 11px; color: #64748b; font-weight: 600; }
.head .grow { flex: 1; }
.iconbtn { border: 0; background: transparent; cursor: pointer; color: #64748b; padding: 4px; border-radius: 8px; display: inline-flex; }
.iconbtn:hover { background: rgba(15,23,42,0.05); color: #0b1528; }

.body { padding: 12px 14px; display: grid; gap: 10px; }
.row { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.row .grow { flex: 1; }
.stat { font-size: 12px; color: #334155; }
.stat strong { color: #0b1528; }
.note { font-size: 11px; color: #64748b; line-height: 1.5; }

.list { display: grid; gap: 6px; max-height: 168px; overflow: auto; }
.item { display: flex; align-items: center; gap: 6px; font-size: 11px; padding: 5px 6px; border-radius: 8px; background: rgba(37,99,235,0.055); }
.item .tok { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; color: #1e3a8a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item .val { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; color: #475569; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item.secret { background: rgba(245,158,11,0.12); }
.item.secret .tok { color: #92400e; }
.cat { font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #2563eb; }
.item.secret .cat { color: #b45309; }

.switch { position: relative; width: 34px; height: 20px; border-radius: 999px; background: #cbd5e1; border: 0; cursor: pointer; transition: background 160ms ease; }
.switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 999px; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,0.2); transition: left 160ms ease; }
.switch[data-on="true"] { background: #2563eb; }
.switch[data-on="true"]::after { left: 16px; }

.foot { display: flex; gap: 8px; padding: 10px 14px 12px; border-top: 1px solid rgba(15,23,42,0.07); }
.btn { flex: 1; border-radius: 10px; border: 1px solid rgba(148,179,224,0.45); background: rgba(255,255,255,0.8); color: #162b4e; font-size: 11.5px; font-weight: 600; padding: 7px 8px; cursor: pointer; }
.btn:hover { background: #fff; border-color: rgba(59,130,246,0.5); }
.btn.primary { background: linear-gradient(180deg,#3b82f6,#2563eb); color: #fff; border-color: rgba(29,78,216,0.4); }
.btn.primary:hover { filter: brightness(1.05); }

.toast {
  position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 2147483001;
  max-width: min(420px, calc(100vw - 32px)); border-radius: 12px; padding: 10px 14px;
  font-size: 12.5px; font-weight: 600; color: #fff; display: flex; gap: 8px; align-items: flex-start;
  box-shadow: 0 18px 40px -18px rgba(15,42,108,0.6); animation: rise 180ms ease-out;
}
.toast.info { background: #1d4ed8; }
.toast.success { background: #047857; }
.toast.danger { background: #b91c1c; }
.toast .sub { font-weight: 500; opacity: 0.92; }
@keyframes rise { from { opacity: 0; transform: translate(-50%, 8px); } to { opacity: 1; transform: translate(-50%, 0); } }
`;

const ICONS = {
  shield:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v6c0 4.2-2.9 7.6-7 9-4.1-1.4-7-4.8-7-9V6l7-3z"/></svg>',
  close:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  settings:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1A1.7 1.7 0 004.6 9a1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9v.1a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/></svg>',
  eye: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="2.6"/></svg>',
};

export function createOverlay(handlers: OverlayHandlers, initialState: OverlayState): OverlayApi {
  const host = document.createElement('div');
  host.setAttribute('data-precloak-ui', 'true');
  host.style.all = 'initial';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = CSS;
  root.appendChild(style);

  const wrap = el('div', { class: 'wrap' });

  const dot = el('span', { class: 'dot' });
  const badge = el('span', { class: 'badge', text: '0' });
  const label = el('span', { class: 'label', text: 'Precloak' });
  const pill = el('button', { class: 'pill', type: 'button' }, [dot, label, badge]);

  const closeBtn = el('button', { class: 'iconbtn', type: 'button', html: ICONS.close, title: 'Hide' });
  const settingsBtn = el('button', { class: 'iconbtn', type: 'button', html: ICONS.settings, title: 'Settings' });
  const head = el('div', { class: 'head' }, [
    el('h1', { text: 'Precloak' }),
    el('span', { class: 'site', text: initialState.siteLabel }),
    el('span', { class: 'grow' }),
    settingsBtn,
    closeBtn,
  ]);

  const statusLine = el('p', { class: 'stat' });
  const noteLine = el('p', { class: 'note' });
  const list = el('div', { class: 'list' });

  const restoreSwitch = el('button', { class: 'switch', type: 'button' }) as HTMLButtonElement;
  const restoreRow = el('div', { class: 'row' }, [
    el('span', { class: 'grow', text: 'Restore values in replies' }),
    restoreSwitch,
  ]);

  const clearBtn = el('button', { class: 'btn', type: 'button', text: 'Clear this chat' });
  const optionsBtn = el('button', { class: 'btn primary', type: 'button', text: 'Settings' });
  const foot = el('div', { class: 'foot' }, [clearBtn, optionsBtn]);

  const body = el('div', { class: 'body' }, [statusLine, noteLine, restoreRow, list]);
  const panel = el('div', { class: 'panel' }, [head, body, foot]);
  panel.hidden = true;

  wrap.append(panel, pill);
  root.appendChild(wrap);

  // Mount only once the DOM exists; content scripts run at document_idle but SPA
  // shells occasionally swap <body>.
  const mount = () => (document.body ?? document.documentElement).appendChild(host);
  mount();

  let state: OverlayState = { ...initialState };
  let toastTimer: number | null = null;

  const render = () => {
    const pending = state.pendingCount;
    const cls =
      state.status === 'blocked'
        ? 'pill blocked'
        : pending > 0
          ? 'pill armed'
          : state.status === 'clean'
            ? 'pill clean'
            : 'pill';
    pill.className = cls;
    badge.textContent = String(pending);
    badge.style.display = pending > 0 || state.status === 'blocked' ? '' : 'none';
    label.textContent =
      state.status === 'blocked'
        ? 'Blocked'
        : pending > 0
          ? 'Protected'
          : state.status === 'sending'
            ? 'Masking…'
            : 'Precloak';

    if (state.status === 'blocked') {
      statusLine.innerHTML = `<strong>Send blocked.</strong> A phrase on your never-send list is present.`;
    } else if (pending > 0) {
      statusLine.innerHTML = `<strong>${pending}</strong> value${pending === 1 ? '' : 's'} will be masked before send.`;
    } else if (state.protectedInChat > 0) {
      statusLine.innerHTML = `Nothing pending. <strong>${state.protectedInChat}</strong> value${state.protectedInChat === 1 ? '' : 's'} protected in this chat.`;
    } else {
      statusLine.textContent = 'Nothing sensitive detected in this message.';
    }

    noteLine.textContent =
      state.status === 'blocked'
        ? 'Remove the phrase to continue. Precloak never sends it, even masked.'
        : `Style: ${state.styleLabel} · detection runs locally, no network calls.`;

    restoreSwitch.dataset.on = String(state.restoreEnabled);
    restoreSwitch.setAttribute('aria-checked', String(state.restoreEnabled));

    list.textContent = '';
    if (state.detections.length > 0) {
      for (const detection of state.detections.slice(0, 12)) {
        const secret = isSecretCategory(detection.category as DetectionCategory);
        const value = el('span', { class: 'val', text: '••••••••' });
        const reveal = el('button', { class: 'iconbtn', type: 'button', html: ICONS.eye, title: 'Reveal' });
        reveal.addEventListener('click', (event) => {
          event.stopPropagation();
          value.textContent = value.textContent === '••••••••' ? detection.value : '••••••••';
        });
        list.appendChild(
          el('div', { class: `item${secret ? ' secret' : ''}` }, [
            el('span', { class: 'tok', text: detection.placeholder }),
            el('span', { class: 'cat', text: detection.category }),
            value,
            reveal,
          ])
        );
      }
    }
  };

  pill.addEventListener('click', (event) => {
    event.stopPropagation();
    panel.hidden = !panel.hidden;
  });
  closeBtn.addEventListener('click', () => {
    panel.hidden = true;
  });
  settingsBtn.addEventListener('click', handlers.onOpenOptions);
  optionsBtn.addEventListener('click', handlers.onOpenOptions);
  clearBtn.addEventListener('click', handlers.onClearChat);
  restoreSwitch.addEventListener('click', (event) => {
    event.stopPropagation();
    handlers.onToggleRestore();
  });

  // Click-through safety: never let our UI leak events into the page.
  for (const type of ['keydown', 'keyup', 'keypress', 'paste', 'input'] as const) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }

  render();

  return {
    update(patch) {
      state = { ...state, ...patch };
      render();
    },
    toast(tone, title, bodyText) {
      root.querySelectorAll('.toast').forEach((node) => node.remove());
      const toast = el('div', { class: `toast ${tone}` });
      toast.appendChild(el('div', {}, [
        el('div', { text: title }),
        ...(bodyText ? [el('div', { class: 'sub', text: bodyText })] : []),
      ]));
      root.appendChild(toast);
      if (toastTimer) window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => toast.remove(), 4200);
    },
    destroy() {
      host.remove();
    },
  };
}
