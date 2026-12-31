import { PRECLOAK_MARK_DATA_URI } from './logo.ts';
import type { Site } from './sites.ts';

/**
 * The page the badge links to.
 *
 * Deliberately server-rendered and dependency-free: it must work for anyone who
 * clicks the badge, with no account, no cookie and no JavaScript required to see
 * the verdict. It states totals and nothing else — no account identity, no
 * prompts, no per-request data.
 */
export function renderVerifyPage(input: {
  site: Site | null;
  pending: boolean;
  requests: number;
  masked: number;
  origin: string;
}): string {
  const { site, pending, requests, masked } = input;

  const state = !site ? 'unknown' : pending ? 'pending' : 'verified';

  const copy = {
    verified: {
      kicker: 'Verified',
      title: `${site?.domain ?? 'This site'} masks its AI traffic.`,
      body:
        'Every request this site sends to an AI provider passes through Precloak first. Emails, phone ' +
        'numbers, card numbers, API keys and other configured patterns are replaced with placeholders ' +
        'before they leave, and only the values its policy allows are put back in the reply.',
      tint: '#0E9F6E',
      ring: 'rgba(14,159,110,0.18)',
      bg: 'rgba(14,159,110,0.08)',
    },
    pending: {
      kicker: 'Registered',
      title: `${site?.domain ?? 'This site'} is registered but idle.`,
      body:
        'The badge is installed, but this site has no live gateway session right now, so there is ' +
        'nothing to verify. Numbers appear here once traffic starts flowing.',
      tint: '#B45309',
      ring: 'rgba(180,83,9,0.18)',
      bg: 'rgba(180,83,9,0.08)',
    },
    unknown: {
      kicker: 'Not found',
      title: 'That badge is not connected to anything.',
      body:
        'No registered site matches this link. A badge copied from another site will land here — ' +
        'which is the point: the seal is worthless without the traffic behind it.',
      tint: '#B42318',
      ring: 'rgba(180,35,24,0.18)',
      bg: 'rgba(180,35,24,0.08)',
    },
  }[state];

  const stats =
    state === 'verified'
      ? `<div class="stats">
          <div class="stat"><span class="n">${requests.toLocaleString('en-US')}</span><span class="k">requests screened</span></div>
          <div class="stat"><span class="n">${masked.toLocaleString('en-US')}</span><span class="k">values masked</span></div>
          <div class="stat"><span class="n">90</span><span class="k">day window</span></div>
        </div>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="${state === 'verified' ? 'index,follow' : 'noindex'}" />
<title>Precloak verification${site ? ` — ${escapeHtml(site.domain)}` : ''}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 32px 20px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    color: #0B1528;
    background:
      radial-gradient(900px 500px at 12% -10%, rgba(96,165,250,.22), transparent 60%),
      radial-gradient(700px 420px at 90% 0%, rgba(167,139,250,.18), transparent 55%),
      linear-gradient(180deg, #F7FAFF 0%, #EAF2FF 100%);
  }
  .card {
    width: 100%; max-width: 560px; background: rgba(255,255,255,.82); border: 1px solid rgba(255,255,255,.9);
    box-shadow: 0 30px 60px -32px rgba(11,21,40,.35), inset 0 1px 0 rgba(255,255,255,.9);
    backdrop-filter: blur(16px) saturate(150%); border-radius: 26px; padding: 34px 32px;
  }
  .brand { display: flex; align-items: center; gap: 9px; font-weight: 700; letter-spacing: -.02em; font-size: 15px; }
  .mark { width: 24px; height: 24px; display: block; }
  .brand span { font-size: 15px; }
  .pill { display: inline-flex; align-items: center; gap: 7px; margin-top: 22px; padding: 6px 11px; border-radius: 999px;
          font-size: 11px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase;
          color: ${copy.tint}; background: ${copy.bg}; box-shadow: inset 0 0 0 1px ${copy.ring}; }
  .pill i { width: 7px; height: 7px; border-radius: 999px; background: ${copy.tint}; display: inline-block; }
  h1 { font-size: 25px; line-height: 1.2; letter-spacing: -.035em; margin: 14px 0 0; }
  p { font-size: 14px; line-height: 1.65; color: #526077; margin: 12px 0 0; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 22px;
           border-top: 1px solid rgba(11,21,40,.08); padding-top: 18px; }
  .stat { display: flex; flex-direction: column; gap: 3px; }
  .n { font-size: 21px; font-weight: 700; letter-spacing: -.03em; }
  .k { font-size: 10.5px; color: #8497B3; text-transform: uppercase; letter-spacing: .05em; }
  .domain { margin-top: 22px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px;
            color: #3A5173; background: rgba(37,99,235,.07); border-radius: 12px; padding: 9px 12px; display: inline-block; }
  .foot { margin-top: 24px; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; font-size: 11.5px; color: #8497B3; }
  a { color: #1D4ED8; text-decoration: none; font-weight: 600; }
  a:hover { text-decoration: underline; }
</style>
</head>
<body>
  <main class="card">
    <div class="brand"><img class="mark" src="${PRECLOAK_MARK_DATA_URI}" alt="" width="24" height="24" /><span>Precloak</span></div>
    <div class="pill"><i></i> ${copy.kicker}</div>
    <h1>${copy.title}</h1>
    <p>${copy.body}</p>
    ${stats}
    ${site ? `<div class="domain">${escapeHtml(site.domain)}</div>` : ''}
    <div class="foot">
      <span>Aggregate counts only. Precloak never publishes prompts, payloads or personal data.</span>
      <a href="${escapeHtml(input.origin)}">What Precloak does →</a>
    </div>
  </main>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
