import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchingAvailability, matchingProvider } from './provider.ts';

const env = { MATCHER_AI_MODE: 'live', MATCHER_LLM_BASE_URL: 'http://127.0.0.1/v1', MATCHER_LLM_MODEL: 'synthetic' };
test('provider forwards actual usage without changing assessments or inventing absent counts', async () => {
  for (const [usage, expected] of [
    [{ prompt_tokens: 123, completion_tokens: 45, total_tokens: 168 }, { prompt_tokens: 123, completion_tokens: 45, total_tokens: 168, metered_calls: 1 }],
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
  assert.deepEqual(received, { total_tokens: 168, metered_calls: 1 });
});

test("Azure endpoints use the signed-in account only when no API key is set", async () => {
  const azure = { ...env, MATCHER_LLM_BASE_URL: "https://example.openai.azure.com/openai/v1", MATCHER_LLM_API_KEY: "" };
  const send = async (config: NodeJS.ProcessEnv, token: () => Promise<string>) => {
    let authorization: string | undefined;
    await matchingProvider(config, async (_url, init) => {
      authorization = (init?.headers as Record<string, string>).Authorization;
      return Response.json({ choices: [{ finish_reason: "stop", message: { content: "{}" } }] });
    }, undefined, token).complete("system", {});
    return authorization;
  };
  const unused = async () => { throw new Error("token requested"); };
  assert.equal(matchingAvailability(azure).available, true);
  assert.equal(matchingAvailability({ ...azure, MATCHER_LLM_BASE_URL: "https://openai.azure.com.example.com/v1" }).available, false);
  assert.equal(await send(azure, async () => "entra-token"), "Bearer entra-token");
  assert.equal(await send({ ...azure, MATCHER_LLM_API_KEY: "configured-key" }, unused), "Bearer configured-key");
  assert.equal(await send({ ...azure, MATCHER_LLM_BASE_URL: "http://127.0.0.1:1234/v1" }, unused), undefined);
  await assert.rejects(send(azure, async () => { throw new Error("private-detail"); }), (error: Error & { status?: number }) =>
    error.status === 503 && /az login/.test(error.message) && !error.message.includes("private-detail"));
});
