# Precloak — browser extension

Masks secrets, personal data, and your own private terms **inside** the composer of ChatGPT, Claude, Gemini, and five other AI chats — before you press send — then puts your real values back into the replies, locally.

This is the only way to protect a normal consumer chat subscription: `chatgpt.com`, `claude.ai`, and `gemini.google.com` do not expose an endpoint you can proxy, so the masking has to happen in the page itself.

---

## Install

### Option A — load it unpacked (2 minutes, works today)

```bash
npm install
npm run build:extension      # writes dist/extension + dist/precloak-extension-1.0.0.zip
```

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** → select the **`dist/extension`** folder.
4. Pin Precloak to the toolbar and open `chatgpt.com`, `claude.ai`, or `gemini.google.com`.
   A Precloak pill appears above the composer. It stays quiet until it detects something.

### Option B — publish it (real production)

The build produces a store-ready zip. Publishing is a one-time manual step because it needs **your** developer account:

1. Go to the [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole) and pay the one-time $5 registration.
2. **New item** → upload `dist/precloak-extension-1.0.0.zip`.
3. Paste the copy from [`store-listing.md`](./store-listing.md) and the policy from [`PRIVACY.md`](./PRIVACY.md).
4. In **Privacy practices**, answer the data-use questions using the permission justifications in `store-listing.md`.
5. Submit. Review typically takes 1–5 business days for extensions with host permissions.

Microsoft Edge Add-ons accepts the same zip. Firefox needs a `browser_specific_settings.gecko.id` entry added to `manifest.json` plus `about:debugging` → *Load Temporary Add-on* for testing.

---

## How it works

```text
you type ──▶ Precloak watches the composer (local, ~240ms debounce)
             │
             ├─ nothing sensitive?  ▸ the page behaves exactly as normal
             │
             └─ something sensitive?
                  ▸ on Enter / send-click, the message is rewritten in place
                    with placeholders, the send is re-issued,
                    and the placeholder map is stored per conversation
                       │
model replies ──▶ placeholders in the reply are swapped back to your
                  real values as they render (secrets stay masked)
```

### Three replacement styles

| Style | What the model sees | When to use it |
| --- | --- | --- |
| **Token** | `[PC_EMAIL_1_9F3A2B]` | You want to see exactly what was removed |
| **Surrogate** | `ava.chen@example.com` | The answer needs natural-language text to be useful |
| **Redact** | `[██████████ EMAIL#1]` | Screenshots and screen shares |

Secrets (`api_key`, `stripe_key`, `github_token`, `aws_access_key`, `slack_token`, `private_key`, `password`, `bearer_token`) are always tokenised and are **never** restored.

### Emergency blocking

Anything on the **never-send** list cancels the send outright and names the phrase. It is not masked and sent — the message does not leave your browser at all.

---

## Settings

Open the extension's **Settings** (toolbar → Settings, or `chrome://extensions` → Details → Extension options):

- replacement style
- which detection categories are on, and the phone-number region
- which categories may be restored in replies (secrets are locked out)
- your own names, identifiers, and phrases to always mask
- the never-send blocklist
- storage footprint, export/import of settings as JSON, and erase-everything

The toolbar popup covers the two things you change mid-conversation (style and restore), plus the last few protected conversations.

---

## Supported sites

ChatGPT · Claude · Gemini · Copilot · Grok · DeepSeek · Perplexity

Each site has a selector list that falls back to generic `[contenteditable]` / `textarea` handling, so a redesign degrades to "still finds the box" instead of breaking. Adding a site is a few lines in [`src/adapters/sites.ts`](./src/adapters/sites.ts) plus the host in `manifest.json`.

---

## Honest limitations

- **Dom-based, not protocol-based.** If a site changes its editor in a way that defeats both `execCommand` and synthetic paste, Precloak cannot rewrite the message. It never sends unmasked text in that case — it leaves your text in the composer and warns you.
- **"New chat" is a shared bucket.** Before a conversation gets its own URL, mappings live under a `:new` key and are migrated to the real id on the first send. Two tabs on two different unsent chats can share that bucket.
- **Detection is deterministic regex,** so it catches shapes, not meanings. It will miss a password written in prose and can occasionally over-match.
- **Restore rewrites rendered text nodes.** If a site re-renders a message, Precloak restores it again — harmless, but you may notice it.
- **Secrets stay masked in replies,** by design.

---

## Development

```bash
npm run build:extension   # bundle + validate manifest + zip
npm test                  # engine, gateway, personal, and extension tests
npx tsc --noEmit          # types across app + extension
```

Layout:

```text
extension/
  manifest.json          MV3 manifest (hosts, permissions, pages)
  build.mjs              esbuild bundling, asset copy, manifest validation, zip
  icons/                 16/32/48/128 generated from the app icon
  src/
    content.ts           composer watching, send interception, restore loop
    background.ts        badge, install defaults, vault pruning
    popup.*              toolbar popup
    options.*            full settings page
    adapters/
      sites.ts           per-site selector registry
      dom.ts             read/write/send primitives with read-back verification
    shared/
      chat.ts            per-conversation vault, migration, pruning
      restore.ts         the restore pass (unit tested against a real DOM)
      settings.ts        settings schema, sanitising, versioned storage
      storage.ts         chrome.storage bridge with in-memory fallback
    ui/
      overlay.ts         the in-page pill, panel, and toasts (Shadow DOM)
      dom.ts, theme.css
```

## Privacy

No network requests. No analytics. No remote code. Every detection, replacement, and restoration runs in the page; mappings live in `chrome.storage.local` on your machine and are pruned after 30 days. See [`PRIVACY.md`](./PRIVACY.md).
