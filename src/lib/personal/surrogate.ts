/**
 * Surrogate generation for Precloak Personal's "Surrogate" masking style.
 *
 * Instead of replacing a value with a visible token, Personal can swap in a
 * realistic stand-in of the same shape (`john.smith@example.com` becomes
 * `ava.chen@example.com`). Models reason about surrogate text far better than
 * bracketed tokens, and the mapping is still reversible locally because the
 * surrogate is unique within a session.
 *
 * Guarantees:
 * - Surrogates are deterministic for a given index, so the same value always
 *   receives the same stand-in inside one session.
 * - Everything is drawn from reserved example domains/numbers, never real ones.
 * - Secrets never receive surrogates: a fake credential is still a credential
 *   it is better not to model. Secrets always fall back to tokens.
 */

import { CATEGORY_MAP, isSecretCategory } from '../precloak/patterns.ts';
import type { DetectionCategory } from '../precloak/types.ts';

const FIRST_NAMES = [
  'Ava',
  'Noah',
  'Mia',
  'Liam',
  'Zoe',
  'Ethan',
  'Nora',
  'Kai',
  'Sofia',
  'Omar',
  'Luca',
  'Amara',
];

const LAST_NAMES = [
  'Chen',
  'Okafor',
  'Rossi',
  'Nakamura',
  'Haddad',
  'Weber',
  'Silva',
  'Novak',
  'Moyo',
  'Rahman',
  'Ibrahim',
  'Petrov',
];

const ORG_NAMES = ['Northwind', 'Contoso', 'Fabrikam', 'Lumina', 'Vantage', 'Meridian'];

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

/**
 * Builds a stand-in value for a detected category.
 *
 * @param category category being replaced
 * @param index 1-based counter within this session
 * @param used   placeholders already emitted (guarantees uniqueness)
 */
export function generateSurrogate(
  category: DetectionCategory,
  index: number,
  used: Set<string>
): string {
  if (isSecretCategory(category)) {
    return '';
  }

  const slot = (index - 1) % (FIRST_NAMES.length * LAST_NAMES.length);
  const first = FIRST_NAMES[slot % FIRST_NAMES.length];
  const last = LAST_NAMES[(slot + Math.floor(slot / FIRST_NAMES.length)) % LAST_NAMES.length];

  let candidate: string;
  switch (category) {
    case 'email':
      candidate = `${first.toLowerCase()}.${last.toLowerCase()}@example.com`;
      break;
    case 'phone':
      candidate = `+1 555 ${pad(Math.floor(index / 100) + 1)}${pad(index % 100)}`;
      break;
    case 'person_name':
      candidate = `${first} ${last}`;
      break;
    case 'personal_id':
      candidate = `PC-${pad(1000 + index, 4)}`;
      break;
    case 'custom':
      candidate = `${ORG_NAMES[(index - 1) % ORG_NAMES.length]} Group`;
      break;
    default:
      candidate = `[${CATEGORY_MAP[category]?.tokenLabel ?? 'VALUE'}_${index}]`;
      break;
  }

  // Keep stand-ins unique inside one session even if a pool slot repeats.
  if (used.has(candidate)) {
    candidate =
      category === 'email'
        ? candidate.replace('@', `${index}@`)
        : `${candidate} ${index}`;
  }

  return candidate;
}
