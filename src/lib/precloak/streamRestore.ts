import { restorePlaceholders } from './restorer.ts';
import type {
  DetectionCategory,
  PlaceholderEntry,
  RestorationPolicy,
  RestorationResult,
} from './types.ts';

/**
 * Streaming-safe placeholder restoration.
 *
 * A provider streams deltas, and a placeholder can be split across them
 * (`[PC_EMA` + `IL_1_9F3A2B]`). Restoring each delta in isolation would either
 * leak a half-placeholder to the client or lose the mapping.
 *
 * This class holds back a small tail so a placeholder is only emitted once it is
 * complete, then restores through the same code path the non-streaming gateway
 * uses — so the security rules (per-request mapping only, secrets never
 * restored) are identical.
 */

const PLACEHOLDER_PREFIX = 'PC_';
const MAX_PLACEHOLDER_LEN = 40;
/** How much trailing text we are willing to hold while waiting for a `]`. */
const DEFAULT_HOLD_CHARS = 64;

export interface StreamRestorerStats {
  restoredCount: number;
  skippedCount: number;
  restoredCategories: DetectionCategory[];
}

export class StreamRestorer {
  private pending = '';
  private restoredCount = 0;
  private skippedCount = 0;
  private categories = new Set<DetectionCategory>();

  constructor(
    private readonly mapping: Map<string, PlaceholderEntry>,
    private readonly policy: RestorationPolicy,
    private readonly holdChars: number = DEFAULT_HOLD_CHARS
  ) {}

  /** Feed one provider delta. Returns text that is safe to emit right now. */
  push(delta: string): string {
    if (!delta) return '';
    this.pending += delta;

    const cut = this.safeCut();
    if (cut <= 0) return '';

    const head = this.pending.slice(0, cut);
    this.pending = this.pending.slice(cut);
    return this.restore(head);
  }

  /** Emit everything still held back. Call once, when the stream ends. */
  flush(): string {
    const rest = this.pending;
    this.pending = '';
    return rest.length > 0 ? this.restore(rest) : '';
  }

  get stats(): StreamRestorerStats {
    return {
      restoredCount: this.restoredCount,
      skippedCount: this.skippedCount,
      restoredCategories: Array.from(this.categories),
    };
  }

  private restore(text: string): string {
    if (text.length === 0) return '';
    const result: RestorationResult = restorePlaceholders(text, this.mapping, this.policy);
    this.restoredCount += result.restoredCount;
    this.skippedCount += result.skippedCount;
    for (const category of result.restoredCategories) this.categories.add(category);
    return result.restoredText;
  }

  /**
   * Everything before this index is final: it cannot be the start of a
   * placeholder whose closing bracket is still in flight.
   */
  private safeCut(): number {
    const pending = this.pending;
    const windowStart = Math.max(0, pending.length - this.holdChars);
    const open = pending.lastIndexOf('[');

    if (open >= 0 && open >= windowStart && this.isPlaceholderStart(pending.slice(open))) {
      return open;
    }
    return pending.length;
  }

  private isPlaceholderStart(segment: string): boolean {
    // `segment` begins with '['.
    const body = segment.slice(1);
    if (body.length === 0) return true;

    const upper = body.toUpperCase();
    // Still typing the prefix itself: '[', '[P', '[PC', '[PC_'
    if (PLACEHOLDER_PREFIX.startsWith(upper)) return true;
    if (!upper.startsWith(PLACEHOLDER_PREFIX)) return false;

    // Past the prefix: keep holding only while it still looks like a token.
    return segment.length <= MAX_PLACEHOLDER_LEN && /^\[PC_[A-Z0-9_]*\]?$/.test(segment.toUpperCase());
  }
}
