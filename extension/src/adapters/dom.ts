/**
 * DOM primitives shared by every site adapter.
 *
 * These AI chat apps rewrite their editor implementations regularly, so the
 * adapter layer never assumes one component library. It reads and writes through
 * three mechanisms that all of them support (plain text edits, execCommand, and
 * paste events) and verifies the write afterwards instead of trusting it.
 */

const PREFERRED_TEXT_SNIPPET = 12;

export function isVisible(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (!el.isConnected) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
}

export function firstVisible<T extends HTMLElement>(selectors: string[], root: ParentNode = document): T | null {
  for (const selector of selectors) {
    let nodes: NodeListOf<HTMLElement>;
    try {
      nodes = root.querySelectorAll<HTMLElement>(selector);
    } catch {
      continue;
    }
    for (const node of Array.from(nodes)) {
      if (isVisible(node)) return node as T;
    }
  }
  return null;
}

export function isTextEntryElement(el: HTMLElement | null): boolean {
  if (!el) return false;
  return (
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLInputElement ||
    el.isContentEditable
  );
}

export function readComposer(el: HTMLElement): string {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    return el.value;
  }
  const text = el.innerText ?? el.textContent ?? '';
  return text.replace(/\u00a0/g, ' ');
}

function setNativeValue(el: HTMLTextAreaElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function pasteInto(el: HTMLElement, text: string): boolean {
  try {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    const event = new ClipboardEvent('paste', {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    });
    el.dispatchEvent(event);
    return true;
  } catch {
    return false;
  }
}

/**
 * Replaces the composer's contents with `text`.
 * Returns true only when a read-back confirms the text landed in the editor.
 */
export function writeComposer(el: HTMLElement, text: string): boolean {
  const snippet = text.slice(0, Math.min(PREFERRED_TEXT_SNIPPET, text.length));

  if (el instanceof HTMLTextAreaElement) {
    setNativeValue(el, text);
    return el.value.includes(snippet);
  }

  el.focus();

  // Select everything, then let the editor's own input pipeline replace it.
  try {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.execCommand('insertText', false, text);
  } catch {
    // fall through to the paste path
  }

  if (readComposer(el).includes(snippet)) return true;

  // Second attempt: a synthetic paste, which ProseMirror, Lexical, and Quill all
  // handle through their normal input handlers.
  if (pasteInto(el, text)) {
    if (readComposer(el).includes(snippet)) return true;
  }

  return false;
}

export function focusComposer(el: HTMLElement): void {
  try {
    el.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);
  } catch {
    // ignore
  }
}

export function isSendButton(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el.hasAttribute('disabled')) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  return true;
}

/**
 * Asks the site to send the current composer contents.
 * Clicks the real send control first; falls back to a synthetic Enter keydown.
 */
export function triggerSend(composer: HTMLElement, sendSelectors: string[]): boolean {
  const button = firstVisible<HTMLElement>(sendSelectors);
  if (button && isSendButton(button)) {
    button.click();
    return true;
  }

  focusComposer(composer);
  const event = new KeyboardEvent('keydown', {
    key: 'Enter',
    code: 'Enter',
    keyCode: 13,
    which: 13,
    bubbles: true,
    cancelable: true,
  } as KeyboardEventInit);
  composer.dispatchEvent(event);
  return true;
}

export function closestSendButton(target: EventTarget | null, sendSelectors: string[]): HTMLElement | null {
  const start = target instanceof Element ? target : null;
  if (!start) return null;
  for (const selector of sendSelectors) {
    try {
      const match = start.closest<HTMLElement>(selector);
      if (match) return match;
    } catch {
      continue;
    }
  }
  return null;
}
