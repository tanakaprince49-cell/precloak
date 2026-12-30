import { describe, expect, it } from 'vitest';
import {
  StreamRestorer,
  chunkForStreaming,
  createSseParser,
  formatSseComment,
  formatSseData,
  createDefaultPolicyConfig,
  maskSensitiveData,
} from '../src/lib/precloak/index.ts';
import type { DetectionCategory, RestorationPolicy } from '../src/lib/precloak/index.ts';

function build(text: string, allowed: DetectionCategory[] = ['email']) {
  const maskResult = maskSensitiveData(text, createDefaultPolicyConfig());
  const policy: RestorationPolicy = {
    enabled: allowed.length > 0,
    allowedCategories: allowed,
    allowSecretRestoration: false,
  };
  return { maskResult, policy };
}

describe('StreamRestorer', () => {
  it('never emits half a placeholder when a delta cuts through one', () => {
    const { maskResult, policy } = build('Reach me at kim@example.com today.');
    const restorer = new StreamRestorer(maskResult.mapping, policy);

    let out = '';
    for (const piece of chunkForStreaming(maskResult.sanitizedText, 3)) {
      out += restorer.push(piece);
    }
    out += restorer.flush();

    const opens = out.split('[PC_').length - 1;
    const wellFormed = out.match(/\[PC_[A-Z_]+_\d+_[A-F0-9]{6}\]/g) ?? [];
    expect(opens - wellFormed.length).toBe(0);
    expect(out).toBe('Reach me at kim@example.com today.');
    expect(restorer.stats.restoredCount).toBe(1);
  });

  it('leaves secrets masked and counts them as skipped', () => {
    const { maskResult, policy } = build('key AKIAIOSFODNN7EXAMPLE ok');
    const restorer = new StreamRestorer(maskResult.mapping, {
      ...policy,
      enabled: true,
      allowedCategories: ['aws_access_key'],
    });

    let out = '';
    for (const piece of chunkForStreaming(maskResult.sanitizedText, 2)) out += restorer.push(piece);
    out += restorer.flush();

    // Even when explicitly allowed, a secret category is never restored.
    expect(out).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(out).toMatch(/\[PC_AWS_KEY_1_[A-F0-9]{6}\]/);
    expect(restorer.stats.restoredCount).toBe(0);
    expect(restorer.stats.skippedCount).toBeGreaterThan(0);
  });

  it('does not stall on ordinary bracketed prose', () => {
    const { maskResult, policy } = build('no pii here');
    const restorer = new StreamRestorer(maskResult.mapping, policy);

    const emitted = restorer.push('Results: [1] alpha, [2] beta, [note] gamma. ');
    // Nothing to hold back: the tail is not a placeholder prefix.
    expect(emitted.length).toBeGreaterThan(30);
    expect(restorer.flush()).toBe('');
  });

  it('holds a lone opening bracket until the next delta arrives', () => {
    const { maskResult, policy } = build('x kim@example.com y');
    const restorer = new StreamRestorer(maskResult.mapping, policy);

    const placeholder = maskResult.detections[0].placeholder;

    const first = restorer.push('Mail ');
    expect(first).toBe('Mail ');

    // The delta ends mid-placeholder: nothing after '[' may leak yet.
    const second = restorer.push(placeholder.slice(0, 6));
    expect(second).toBe('');

    const third = restorer.push(`${placeholder.slice(6)} done`);
    const rest = third + restorer.flush();
    expect(rest).toBe('kim@example.com done');
  });
});

describe('SSE parsing', () => {
  it('reassembles frames split across chunk boundaries', () => {
    const parser = createSseParser();
    const wire = formatSseData({ a: 1 }) + formatSseData('[DONE]');

    const frames = [...parser.push(wire.slice(0, 7)), ...parser.push(wire.slice(7)), ...parser.flush()];
    expect(frames.map((f) => f.data)).toEqual(['{"a":1}', '[DONE]']);
  });

  it('keeps multi-line data together and ignores comments', () => {
    const parser = createSseParser();
    const frames = parser.push(': heartbeat\ndata: line1\ndata: line2\n\n');
    expect(frames).toHaveLength(2);
    expect(frames[0].comment).toBe('heartbeat');
    expect(frames[1].data).toBe('line1\nline2');
  });

  it('formats comments without newline injection', () => {
    expect(formatSseComment('a\nb')).toBe(': a b\n\n');
  });
});
