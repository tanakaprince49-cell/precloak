/**
 * The restore pass: swap placeholders back to real values in rendered text.
 *
 * Extracted from the content script so its rules can be tested directly against
 * a real DOM. Four rules matter, and each one has a test:
 *
 *  1. Only values from this conversation's map are substituted.
 *  2. Editors and inputs are never rewritten.
 *  3. Precloak's own UI is never rewritten.
 *  4. Secret categories are never restored, no matter what the settings say.
 */

import { isSecretCategory } from '../../../src/lib/precloak/patterns.ts';
import type { DetectionCategory } from '../../../src/lib/precloak/types.ts';
import type { VaultEntry } from '../../../src/lib/personal/types.ts';

export interface RestoreOutcome {
  restored: number;
  nodes: number;
}

function escapeForRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @param root    subtree to scan (usually `document.body`)
 * @param entries placeholder map for the current conversation
 * @param allowed categories the user permits restoring
 * @param uiAttribute attribute marking Precloak's own elements
 */
export function restorePlaceholdersInDom(
  root: ParentNode,
  entries: VaultEntry[],
  allowed: DetectionCategory[],
  uiAttribute = 'data-precloak-ui'
): RestoreOutcome {
  if (entries.length === 0) return { restored: 0, nodes: 0 };

  const allowedSet = new Set<DetectionCategory>(allowed);
  const restorable = entries.filter(
    (entry) => allowedSet.has(entry.category) && !isSecretCategory(entry.category)
  );
  if (restorable.length === 0) return { restored: 0, nodes: 0 };

  const values = new Map(restorable.map((entry) => [entry.placeholder, entry.value]));
  const pattern = new RegExp(restorable.map((entry) => escapeForRegex(entry.placeholder)).join('|'), 'g');

  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT, {
    acceptNode(node: Node): number {
      const text = node.nodeValue;
      if (!text || text.indexOf('[PC_') === -1) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest(`[${uiAttribute}]`)) return NodeFilter.FILTER_REJECT;
      if (parent.closest('textarea, input, [contenteditable="true"], [contenteditable=""]')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const targets: Text[] = [];
  while (walker.nextNode()) targets.push(walker.currentNode as Text);

  let restored = 0;
  let nodes = 0;

  for (const node of targets) {
    const before = node.nodeValue ?? '';
    let count = 0;
    const after = before.replace(pattern, (token) => {
      const value = values.get(token);
      if (value === undefined) return token;
      count += 1;
      return value;
    });
    if (count > 0 && after !== before) {
      node.nodeValue = after;
      restored += count;
      nodes += 1;
    }
  }

  return { restored, nodes };
}
