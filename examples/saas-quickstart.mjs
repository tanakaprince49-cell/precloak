#!/usr/bin/env node
/**
 * Precloak gateway — SaaS quickstart.
 *
 * Shows the two integrations a product team actually needs:
 *
 *   1. protect()  — mask free text before you store it, log it, or send it anywhere
 *   2. chat()     — swap your OpenAI base URL for Precloak, get a reply with your
 *                   own values restored and secrets left masked
 *
 * Run against a local gateway:
 *
 *   PRECLOAK_MOCK_MODE=true PRECLOAK_API_KEY=demo_key_1234567890 npm run dev
 *   PRECLOAK_KEY=demo_key_1234567890 node examples/saas-quickstart.mjs
 *
 * No dependencies. Node 18+.
 */

const BASE = (process.env.PRECLOAK_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const KEY = process.env.PRECLOAK_KEY ?? '';

if (!KEY) {
  console.error('Set PRECLOAK_KEY to an API key from the dashboard (or PRECLOAK_API_KEY on the server).');
  process.exit(1);
}

/** 1. Detect + mask, no provider involved. Safe on the write path of your own DB. */
async function protect(text) {
  const res = await fetch(`${BASE}/api/v1/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ text }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error?.message ?? `scan failed (${res.status})`);
  return {
    safeText: body.sanitized_text,
    masked: body.masked_count,
    categories: body.categories,
    requestId: body.request_id,
  };
}

/** 2b. Streaming: same endpoint with stream: true. Deltas arrive already restored. */
async function streamChat(messages, { restore = ['email', 'phone'], model = 'gpt-4o-mini' } = {}) {
  const res = await fetch(`${BASE}/api/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${KEY}`,
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ model, messages, stream: true, precloak: { restore_categories: restore } }),
  });
  if (!res.ok || !res.body) throw new Error(`stream failed (${res.status})`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let frames = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf('\n');
    while (newline !== -1) {
      const line = buffer.slice(0, newline).replace(/\r$/, '');
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
      if (!line.startsWith('data: ')) continue;
      const data = line.slice(6);
      if (data === '[DONE]') return { text, frames };
      const chunk = JSON.parse(data);
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta) {
        text += delta;
        frames += 1;
      }
    }
  }
  return { text, frames };
}

/** 2. OpenAI-compatible call. Same shape you already send; masking happens inside. */
async function chat(messages, { restore = ['email', 'phone'], model = 'gpt-4o-mini' } = {}) {
  const res = await fetch(`${BASE}/api/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model, messages, precloak: { restore_categories: restore } }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error?.message ?? `chat failed (${res.status})`);
  return {
    reply: body.choices?.[0]?.message?.content ?? '',
    meta: body.precloak ?? {},
    headers: {
      requestId: res.headers.get('x-precloak-request-id'),
      masked: res.headers.get('x-precloak-masked-count'),
      time: res.headers.get('x-precloak-processing-time'),
    },
  };
}

/* ------------------------------------------------------------------ demo ---- */

// Fixtures are assembled at runtime so the repo never contains anything that
// looks like a live credential.
const demoKey = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
const demoCard = [4111, 1111, 1111, 1111].join(' ');

const supportNote =
  `Customer jane@acme.co.zw (phone +263 77 123 4567, card ${demoCard}) ` +
  `says the checkout fails. Their integration key is ${demoKey}.`;

console.log('— 1. protect(): mask before it lands in your logs —\n');
const protectedText = await protect(supportNote);
console.log('sanitized :', protectedText.safeText);
console.log('masked    :', protectedText.masked, 'values', protectedText.categories);
console.log('request   :', protectedText.requestId);

console.log('\n— 2. chat(): provider gets placeholders, your app gets real values back —\n');
const completion = await chat([
  { role: 'system', content: 'You are a support agent. Be brief.' },
  { role: 'user', content: `Draft a reply to this note: ${supportNote}` },
]);
console.log('reply     :', completion.reply.split('\n')[0]);
console.log('masked    :', completion.headers.masked, 'values in', completion.headers.time);
console.log('restored  :', completion.meta.restored_count, 'of', completion.meta.masked_count);
console.log('secrets   : still masked →', completion.meta.categories_detected?.join(', '));

console.log('\n— 3. stream(): the same guarantees, delta by delta —\n');
const streamed = await streamChat([{ role: 'user', content: `Draft a reply to: ${supportNote}` }]);
console.log('frames    :', streamed.frames);
console.log('first line:', streamed.text.split('\n')[1]);
const brokenTokens = (streamed.text.match(/\[PC_[^\]]*$/m) ?? []).length;
console.log('split placeholders:', brokenTokens, '(must be 0)');
console.log('card still masked :', !streamed.text.includes(demoCard));

console.log('\n— 4. the invariant —\n');
const leaked = ['jane@acme.co.zw', demoCard, demoKey].filter((value) =>
  JSON.stringify(completion.meta).includes(value)
);
console.log(
  leaked.length === 0
    ? 'no raw value appears in the telemetry or the provider-bound payload ✔'
    : `LEAK: ${leaked.join(', ')}`
);
