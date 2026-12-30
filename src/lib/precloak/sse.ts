/**
 * Minimal Server-Sent Events reader/writer for the gateway's streaming path.
 *
 * Deliberately small: only what OpenAI-compatible clients actually use —
 * `data:` payloads, optional `event:` names, comment lines, and the `[DONE]`
 * sentinel. Buffers partial lines across chunk boundaries.
 */

export interface SseFrame {
  event?: string;
  data: string;
  comment?: string;
}

export interface SseParser {
  push(chunk: string): SseFrame[];
  flush(): SseFrame[];
}

export function createSseParser(): SseParser {
  let buffer = '';
  let eventName: string | undefined;
  let dataLines: string[] = [];
  let comments: string[] = [];

  const drain = (): SseFrame[] => {
    const frames: SseFrame[] = [];
    if (comments.length > 0) {
      frames.push({ comment: comments.join('\n'), data: '' });
    }
    if (dataLines.length > 0 || (eventName && eventName.length > 0)) {
      frames.push({ event: eventName, data: dataLines.join('\n') });
    }
    dataLines = [];
    comments = [];
    eventName = undefined;
    return frames;
  };

  const consumeLine = (line: string, frames: SseFrame[]): void => {
    if (line.length === 0) {
      frames.push(...drain());
      return;
    }
    if (line.startsWith(':')) {
      comments.push(line.slice(1).trim());
      return;
    }
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    const rawValue = colon === -1 ? '' : line.slice(colon + 1);
    const value = rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue;

    if (field === 'event') eventName = value;
    else if (field === 'data') dataLines.push(value);
    // `id:` and `retry:` are irrelevant for a proxy that never resumes.
  };

  return {
    push(chunk: string): SseFrame[] {
      buffer += chunk;
      const frames: SseFrame[] = [];
      let newline = buffer.indexOf('\n');
      while (newline !== -1) {
        let line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        consumeLine(line, frames);
        newline = buffer.indexOf('\n');
      }
      return frames;
    },
    flush(): SseFrame[] {
      const frames: SseFrame[] = [];
      if (buffer.length > 0) {
        consumeLine(buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer, frames);
        buffer = '';
      }
      frames.push(...drain());
      return frames;
    },
  };
}

/** Serialises one JSON payload as an SSE `data:` frame. */
export function formatSseData(payload: unknown): string {
  return `data: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n\n`;
}

/** SSE comment — ignored by every compliant client, useful for end-of-stream telemetry. */
export function formatSseComment(text: string): string {
  return `: ${text.replace(/[\r\n]+/g, ' ')}\n\n`;
}

export const SSE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  // Defeats proxy buffering (nginx) so deltas arrive as they are produced.
  'X-Accel-Buffering': 'no',
};

/** Splits text into chunks while deliberately cutting through placeholders. */
export function chunkForStreaming(text: string, size = 9): string[] {
  const chunks: string[] = [];
  for (let index = 0; index < text.length; index += size) {
    chunks.push(text.slice(index, index + size));
  }
  return chunks;
}
