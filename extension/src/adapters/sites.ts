/**
 * Site registry.
 *
 * Each entry lists the selectors we prefer, most specific first. When a site
 * ships a redesign, its selector list degrades to the shared generic fallbacks
 * rather than breaking outright — the extension still finds a text box.
 */

export interface SiteConfig {
  id: string;
  label: string;
  hostnames: string[];
  /** Composer candidates, most specific first. */
  composer: string[];
  /** Send-button candidates. */
  send: string[];
}

const GENERIC_COMPOSER = [
  'div[contenteditable="true"]',
  'textarea[placeholder]',
  'textarea',
];

const GENERIC_SEND = [
  'button[aria-label*="send" i]',
  'button[data-testid*="send" i]',
  'button[type="submit"]',
];

export const SITES: SiteConfig[] = [
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    hostnames: ['chatgpt.com', 'chat.openai.com'],
    composer: [
      '#prompt-textarea[contenteditable="true"]',
      'div#prompt-textarea',
      'textarea#prompt-textarea',
      'form div[contenteditable="true"]',
      ...GENERIC_COMPOSER,
    ],
    send: [
      'button[data-testid="send-button"]',
      'button[aria-label="Send prompt"]',
      'button[aria-label*="Send prompt" i]',
      ...GENERIC_SEND,
    ],
  },
  {
    id: 'claude',
    label: 'Claude',
    hostnames: ['claude.ai'],
    composer: [
      'div[contenteditable="true"].ProseMirror',
      'fieldset div[contenteditable="true"]',
      'div[contenteditable="true"][data-placeholder]',
      ...GENERIC_COMPOSER,
    ],
    send: [
      'button[aria-label="Send message" i]',
      'button[aria-label="Send Message" i]',
      'button[type="button"][aria-label*="send" i]',
      ...GENERIC_SEND,
    ],
  },
  {
    id: 'gemini',
    label: 'Gemini',
    hostnames: ['gemini.google.com'],
    composer: [
      'rich-textarea div[contenteditable="true"]',
      'div.ql-editor[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      ...GENERIC_COMPOSER,
    ],
    send: [
      'button[aria-label*="send message" i]',
      'button.send-button',
      'button[aria-label*="send" i]',
      ...GENERIC_SEND,
    ],
  },
  {
    id: 'copilot',
    label: 'Copilot',
    hostnames: ['copilot.microsoft.com'],
    composer: ['textarea#userInput', 'textarea[data-testid*="input" i]', ...GENERIC_COMPOSER],
    send: ['button[data-testid*="send" i]', 'button[title*="Send" i]', ...GENERIC_SEND],
  },
  {
    id: 'grok',
    label: 'Grok',
    hostnames: ['grok.com'],
    composer: ['div[contenteditable="true"]', 'textarea', ...GENERIC_COMPOSER],
    send: ['button[aria-label*="submit" i]', 'button[type="submit"]', ...GENERIC_SEND],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    hostnames: ['chat.deepseek.com'],
    composer: ['textarea#chat-input', 'textarea', ...GENERIC_COMPOSER],
    send: ['div[role="button"][aria-disabled="false"]', 'button[type="submit"]', ...GENERIC_SEND],
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    hostnames: ['www.perplexity.ai', 'perplexity.ai'],
    composer: ['textarea[placeholder]', 'div[contenteditable="true"]', ...GENERIC_COMPOSER],
    send: ['button[aria-label*="submit" i]', 'button[aria-label*="send" i]', ...GENERIC_SEND],
  },
];

export const SITE_HOSTS = SITES.flatMap((site) => site.hostnames.map((host) => `https://${host}/*`));

export function siteForHostname(hostname: string): SiteConfig | null {
  const host = hostname.toLowerCase();
  return (
    SITES.find((site) => site.hostnames.some((candidate) => host === candidate || host.endsWith(`.${candidate}`))) ??
    null
  );
}

export function siteForUrl(href: string): SiteConfig | null {
  try {
    return siteForHostname(new URL(href).hostname);
  } catch {
    return null;
  }
}
