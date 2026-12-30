# Precloak privacy policy

**Last updated: 2026-12-30**

Precloak masks sensitive information in your messages before they are sent to a third-party AI chat service, and restores that information in the replies you read.

## The short version

Precloak does not collect, transmit, sell, or share any data. It has no servers, no accounts, no analytics, and no remote code. Everything it does happens inside your browser.

## What Precloak processes, and where

| Data | Where it lives | Who can see it |
| --- | --- | --- |
| Your message text | The page you are typing in, and briefly in the extension's memory | You. It is never sent to Precloak. |
| The placeholder → real-value map for a conversation | `chrome.storage.local` on your device | You, and anyone with access to your browser profile |
| Your settings (terms, blocklist, style) | `chrome.storage.local` on your device | You, and anyone with access to your browser profile |

Stored conversation maps are automatically deleted after **30 days**, and you can erase everything from **Settings → Data & privacy** at any time. Deleting a conversation's map means replies can no longer be un-masked; Precloak keeps no other copy.

## What Precloak never does

- No network requests from the extension, at any point.
- No analytics, telemetry, crash reporting, or "anonymous usage data".
- No remote code loading — the extension ships as fixed, reviewable JavaScript.
- No reading of pages other than the AI chat sites listed in the manifest, and only to find the message composer and the rendered replies.
- No access to your passwords, cookies, browsing history, or clipboard.

## Permissions, and why each one is needed

| Permission | Reason |
| --- | --- |
| `storage` | Save your rules and the per-conversation placeholder maps on your device. |
| `alarms` | Periodically delete stored conversation maps older than 30 days. |
| Host access to the listed AI chat sites | Read the composer to detect sensitive values, rewrite the message before send, and restore values in the replies. Limited to the sites listed in `manifest.json`. |

## The one thing to understand

When Precloak masks a value, **the masked text is what the AI provider receives**. Your real values stay in your browser. But Precloak is a redaction tool, not an anonymity guarantee: the surrounding text you write is still sent to the provider under their terms, and a model may infer things from context.

## Contact

Open an issue at <https://github.com/tanakaprince49-cell/precloak/issues>.
