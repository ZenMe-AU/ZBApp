import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressStream } from '../../IDT/func/src/progress-stream.ts';
import { readTwinStream } from './digital-twin-stream.ts';
import { TwinError } from '../../IDT/func/src/http.ts';

test('progress reaches the consumer before the final verified result is available', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const events: unknown[] = [];
  const stream = progressStream(async emit => {
    emit({ stage: 'tool', tool: 'read_preferences', status: 'running' });
    await gate;
    emit({ stage: 'tool', tool: 'read_preferences', status: 'ok' });
    emit({ stage: 'reviewing' });
    return { reply: 'Reviewed answer' };
  });
  const result = readTwinStream(new Response(stream), event => { events.push(event); if (events.length === 1) release(); });
  assert.deepEqual(await result, { reply: 'Reviewed answer' });
  assert.deepEqual(events, [
    { stage: 'tool', tool: 'read_preferences', status: 'running' },
    { stage: 'tool', tool: 'read_preferences', status: 'ok' }, { stage: 'reviewing' },
  ]);
});
test('review failure is an error, never a successful answer or leaked internal exception', async () => {
  for (const error of [new TwinError(502, 'Review rejected.'), Error('SECRET_PROVIDER_PAYLOAD')]) {
    const response = new Response(progressStream(async emit => { emit({ stage: 'reviewing' }); throw error; }));
    await assert.rejects(readTwinStream(response, () => {}), { message: error instanceof TwinError ? error.message : 'The digital twin request failed. Please retry.' });
  }
});
test('client detects truncated responses and accepts split UTF-8 and JSON chunks', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify({ type: 'result', data: { reply: '안녕하세요' } }) + '\n');
  const chunks = new ReadableStream<Uint8Array>({ start(c) { for (const byte of bytes) c.enqueue(Uint8Array.of(byte)); c.close(); } });
  assert.deepEqual(await readTwinStream(new Response(chunks), () => {}), { reply: '안녕하세요' });
  await assert.rejects(readTwinStream(new Response('{"type":"progress","data":{"stage":"reviewing"}}\n'), () => {}), /interrupted/);
});
test('disconnected delivery still allows the operation to finish safely', async () => {
  let release!: () => void, finished!: () => void;
  const gate = new Promise<void>(r => { release = r; });
  const done = new Promise<void>(r => { finished = r; });
  const stream = progressStream(async emit => { await gate; emit({ stage: 'reviewing' }); finished(); return {}; });
  await stream.cancel(); release(); await done;
});
