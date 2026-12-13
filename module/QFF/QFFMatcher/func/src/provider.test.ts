import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchingProvider } from './provider.ts';

const env = { MATCHER_AI_MODE: 'live', MATCHER_LLM_BASE_URL: 'http://127.0.0.1/v1', MATCHER_LLM_MODEL: 'synthetic' };
test('provider forwards actual usage without changing assessments or inventing absent counts', async () => {
  for (const [usage, expected] of [
    [{ prompt_tokens: 123, completion_tokens: 45, total_tokens: 168 }, { prompt_tokens: 123, completion_tokens: 45, total_tokens: 168 }],
    [{ prompt_tokens: 0, completion_tokens: -1, total_tokens: '12', secret: 'private' }, { prompt_tokens: 0 }],
    [{ prompt_tokens: 1.5, completion_tokens: null }, undefined],
    [undefined, undefined],
  ] as const) {
    let received: Record<string, number> | undefined;
    const provider = matchingProvider(env, async () => new Response(JSON.stringify({ usage,
      choices: [{ finish_reason: 'stop', message: { content: '{"assessments":[]}' } }],
    })), value => { received = value; });
    assert.deepEqual(await provider.complete('test', {}), { assessments: [] });
    assert.deepEqual(received, expected);
  }
});

test('provider retains reported token usage when generated JSON is unusable', async () => {
  let received: Record<string, number> | undefined;
  const provider = matchingProvider(env, async () => new Response(JSON.stringify({ usage: { total_tokens: 168 },
    choices: [{ finish_reason: 'length', message: { content: 'invalid' } }],
  })), value => { received = value; });
  await assert.rejects(provider.complete('test', {}), { status: 502 });
  assert.deepEqual(received, { total_tokens: 168 });
});
