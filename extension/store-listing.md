# Chrome Web Store listing copy

Paste these into the developer dashboard. Fields are labelled to match the form.

---

## Name

`Precloak — Private AI`

## Short description (132 char limit)

`Masks secrets and personal data before you send a prompt to ChatGPT, Claude, or Gemini. Runs entirely on your device.`

## Category

Productivity → Tools

## Detailed description

```
Precloak protects what you paste into AI chats.

You are mid-conversation with ChatGPT and you need to include a customer's email, an invoice number, your API key, or your own address. Precloak masks those values inside the message box before you hit send — then quietly puts them back into the reply, locally, so the answer still makes sense to you.

WHAT IT DOES

• Detects secrets and personal data as you type: emails, phone numbers, names and identifiers you configure, passwords, API keys, cloud and payment tokens, private keys, and your own custom phrases.
• Masks them the moment you press send, replacing them with placeholders, realistic stand-ins, or blackout bars — your choice.
• Restores your real values in the model's reply for the categories you allow. Secrets are never restored, ever.
• Hard-blocks any phrase on your never-send list. Precloak cancels the send and tells you what it found.
• Keeps one placeholder map per conversation, so a long thread stays coherent.
• Shows a small pill above the composer with a live count of what would be masked. If nothing sensitive is in the message, it does nothing at all.

WORKS WITH

ChatGPT · Claude · Gemini · Copilot · Grok · DeepSeek · Perplexity

PRIVACY

There is no server. Precloak makes no network requests: detection, replacement, storage, and restoration all run inside your browser. No account, no sync, no analytics, no telemetry, no remote code. Placeholder maps stay in this browser's local storage and are deleted automatically after 30 days. You can erase everything at any time from Settings.

HONEST LIMITS

Detection is deterministic pattern matching, so it recognises shapes rather than meaning: it can miss a secret written in prose and can occasionally over-match ordinary text. It protects what you route through it — it cannot intercept traffic from other extensions or apps. If a site changes its editor in a way Precloak cannot rewrite, it warns you instead of sending unmasked text.

Precloak is a redaction tool, not an anonymity guarantee: the surrounding text is still sent to the AI provider under their terms.
```

## Permission justifications

The reviewer will ask for one line per permission. Use these verbatim.

**`storage`**
> Saves the user's masking rules and the placeholder-to-value maps for their conversations. Nothing is transmitted; all data stays in the browser's local extension storage and is pruned after 30 days.

**`alarms`**
> Schedules the periodic deletion of stored conversation maps older than 30 days, so sensitive mappings cannot accumulate indefinitely.

**Host permissions (`chatgpt.com`, `claude.ai`, `gemini.google.com`, and five others)**
> The extension's single purpose is to mask sensitive text in the message composer of AI chat sites and restore it in the rendered replies. Reading the composer and the reply text on these exact hosts is the only way to do that, because these services do not offer an API for consumer subscriptions. No other sites are accessed.

## Remote code

> No. The extension ships as bundled, reviewable JavaScript with no `eval`, no dynamic imports of remote modules, and no network requests of any kind.

## Data usage disclosures

Answer **"No"** to every category — this extension does not collect or transmit any of them:

- Personally identifiable information
- Health information
- Financial and payment information
- Authentication information
- Personal communications
- Location
- Web history
- User activity
- Website content

Then confirm all three certifications:

- Data is not being sold to third parties — **true**
- Data is not being used or transferred for purposes unrelated to the item's single purpose — **true**
- Data is not being used or transferred to determine creditworthiness or for lending — **true**

## Single purpose statement

> Mask sensitive information in AI chat messages before they are sent, and restore it in the replies the user reads.

## Privacy policy URL

Host `PRIVACY.md` anywhere public (GitHub Pages, a gist, or the repo's rendered file) and paste that URL.

## Screenshots to capture

1. A chat composer with the Precloak pill showing "Protected · 3".
2. The same message after send, showing placeholders in your own message.
3. The expanded pill panel listing what was found, with values hidden.
4. Settings page with the never-send blocklist.

## Support / homepage

`https://github.com/tanakaprince49-cell/precloak`
