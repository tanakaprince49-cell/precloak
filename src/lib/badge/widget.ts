/**
 * The badge widget, served at GET /badge.js.
 *
 * Kept as a string so the API can serve it from any runtime — including
 * serverless, where reading `public/` off disk is not guaranteed. Plain browser
 * JavaScript: no build step, no imports, no network calls.
 */
export const BADGE_WIDGET_SOURCE = String.raw`/*!
 * Protected by Precloak — embeddable badge.
 *
 *   <script src="https://your-gateway/badge.js" data-site="site_xxx" async></script>
 *
 * Design guardrails, borrowed from the badges that survive contact with real
 * websites (TrustArc, Cookiebot, reCAPTCHA) and from the Web Component pattern:
 *
 *  - closed shadow root, so the host page's CSS cannot restyle it and its own
 *    scripts cannot reach inside it;
 *  - ':host { all: initial }', so a global '* { box-sizing… }' reset cannot leak
 *    in and mutate the layout (the most common way an embed badge breaks);
 *  - zero network requests after this file: the mark is inline SVG, no fonts, no
 *    images, no tracking pixels;
 *  - nothing about the visitor is read or sent. The badge only links to the
 *    verification page, which is a public, aggregate-only status check;
 *  - dismissible, because a badge that cannot be removed is a badge people rip
 *    out of the page instead of leaving in.
 *
 * Config via attributes on the script tag:
 *   data-site      registered site id (recommended; enables the /verify link)
 *   data-label     custom text, default "Protected by Precloak"
 *   data-theme     "auto" (default) | "light" | "dark"
 *   data-position  "bottom-right" (default) | "bottom-left" | "inline"
 *   data-dismiss   "true" (default) | "false"
 */
(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__precloakBadgeLoaded) return;
  window.__precloakBadgeLoaded = true;

  var script = document.currentScript;
  if (!script) {
    var scripts = document.querySelectorAll('script[src*="badge.js"]');
    script = scripts[scripts.length - 1];
  }

  var config = {
    site: (script && script.getAttribute('data-site')) || '',
    label: (script && script.getAttribute('data-label')) || 'Protected by Precloak',
    theme: (script && script.getAttribute('data-theme')) || 'auto',
    position: (script && script.getAttribute('data-position')) || 'bottom-right',
    dismiss: (script && script.getAttribute('data-dismiss')) !== 'false',
    origin: (function () {
      try {
        return new URL(script.src, window.location.href).origin;
      } catch (error) {
        return '';
      }
    })(),
  };

  var DISMISS_KEY = 'pc_badge_dismissed:' + (config.site || 'default');
  try {
    if (config.dismiss && window.localStorage.getItem(DISMISS_KEY) === '1') return;
  } catch (error) {
    /* storage blocked: show the badge, just do not remember dismissals */
  }

  /* ------------------------------------------------------- inline assets */

  var VOLT =
    '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" focusable="false">' +
    '<path fill="currentColor" d="M12 1.8 3.7 5.1v6.2c0 5 3.5 9.7 8.3 11 4.8-1.3 8.3-6 8.3-11V5.1L12 1.8Z" opacity=".22"/>' +
    '<path fill="currentColor" d="M12 3.5 5.3 6.1v5.2c0 4.1 2.8 7.9 6.7 9 3.9-1.1 6.7-4.9 6.7-9V6.1L12 3.5Zm0 2.3 4.9 1.9v3.6c0 3-1.9 5.8-4.9 6.8-3-1-4.9-3.8-4.9-6.8V7.7L12 5.8Z"/>' +
    '<path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" d="m9.6 11.9 1.7 1.7 3.2-3.3"/>' +
    '</svg>';

  var CROSS =
    '<svg viewBox="0 0 12 12" width="9" height="9" aria-hidden="true" focusable="false">' +
    '<path stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg>';

  var verifyHref = config.origin + '/verify' + (config.site ? '?site=' + encodeURIComponent(config.site) : '');

  /* ------------------------------------------------------------- element */

  var sheet =
    ':host{all:initial;' +
    (config.position === 'inline'
      ? 'display:inline-block;'
      : 'position:fixed;z-index:2147483000;' +
        (config.position === 'bottom-left' ? 'left:14px;' : 'right:14px;') +
        'bottom:14px;') +
    '}' +
    '.wrap{display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;' +
    'padding:5px 9px;border-radius:999px;font:500 11px/1.1 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;' +
    'letter-spacing:.01em;text-decoration:none;white-space:nowrap;' +
    'background:rgba(255,255,255,.92);color:#0B1528;border:1px solid rgba(11,21,40,.10);' +
    'box-shadow:0 6px 18px -8px rgba(11,21,40,.35);backdrop-filter:saturate(140%) blur(8px);' +
    'transition:transform .16s ease,box-shadow .16s ease;transform:translateZ(0);}' +
    '.wrap:hover{transform:translateY(-1px);box-shadow:0 10px 22px -10px rgba(11,21,40,.42);}' +
    '.wrap:focus-visible{outline:2px solid #2563EB;outline-offset:2px;}' +
    '.mark{display:inline-flex;color:#2563EB;}' +
    '.name{font-weight:600;}' +
    '.x{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;margin-left:1px;' +
    'border:0;padding:0;border-radius:999px;background:transparent;color:#8497B3;cursor:pointer;}' +
    '.x:hover{background:rgba(11,21,40,.08);color:#0B1528;}' +
    '@media (prefers-color-scheme:dark){' +
    ':host-context(*){}}' +
    '.dark .wrap{background:rgba(11,21,40,.90);color:#EAF2FF;border-color:rgba(255,255,255,.14);}' +
    '.dark .mark{color:#7CB3FF;}' +
    '.dark .x{color:#8FA6C4;}' +
    '.dark .x:hover{background:rgba(255,255,255,.12);color:#fff;}' +
    '@media (prefers-reduced-motion:reduce){.wrap{transition:none;}}';

  function wantsDark() {
    if (config.theme === 'dark') return true;
    if (config.theme === 'light') return false;
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch (error) {
      return false;
    }
  }

  function mount() {
    if (document.querySelector('precloak-badge')) return;

    var host = document.createElement('precloak-badge');
    // Closed: page scripts cannot reach in and rewrite the badge.
    var root = host.attachShadow({ mode: 'closed' });
    if (wantsDark()) host.classList.add('dark');

    var style = document.createElement('style');
    style.textContent = sheet;

    var link = document.createElement('a');
    link.className = 'wrap';
    link.href = verifyHref;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', config.label + ' — verify protection status');
    link.setAttribute('title', 'AI requests from this site are scrubbed of secrets and personal data');

    var mark = document.createElement('span');
    mark.className = 'mark';
    mark.innerHTML = VOLT;

    var text = document.createElement('span');
    text.className = 'name';
    text.textContent = config.label;

    link.appendChild(mark);
    link.appendChild(text);

    if (config.dismiss) {
      var close = document.createElement('button');
      close.className = 'x';
      close.type = 'button';
      close.setAttribute('aria-label', 'Dismiss badge');
      close.innerHTML = CROSS;
      close.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        try {
          window.localStorage.setItem(DISMISS_KEY, '1');
        } catch (error) {
          /* ignore */
        }
        host.remove();
      });
      var holder = document.createElement('span');
      holder.style.display = 'inline-flex';
      holder.style.alignItems = 'center';
      holder.appendChild(link);
      holder.appendChild(close);
      root.appendChild(style);
      root.appendChild(holder);
    } else {
      root.appendChild(style);
      root.appendChild(link);
    }

    document.body.appendChild(host);

    if (config.theme === 'auto') {
      try {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function (event) {
          host.classList.toggle('dark', event.matches);
        });
      } catch (error) {
        /* older browsers: initial theme stands */
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
`;
