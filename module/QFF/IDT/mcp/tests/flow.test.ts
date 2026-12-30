import { startFixture, snapshot } from './http-fixture.ts';
import { loadRepositoryContext } from '../repository-mcp-client.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { twinProvider } from '../../func/src/provider.ts';
import { answerTwin, parseQuery } from '../../func/src/twin.ts';
import type { TwinContext } from '../../func/src/contracts.ts';

const context: TwinContext = { identity_id: 'DT', display_name: 'Synthetic', identity_revision: 'r1', input_revision: 'i1', include_profile: false, private_topics: [],
  sources: [{ id: 'preference:mini', kind: 'preference', text: 'Enjoys mini golf.' }] };
const candidate = { status: 'grounded', reply: 'Enjoys mini golf.', evidence: [{ source_id: 'preference:mini', quote: 'Enjoys mini golf.' }], unknowns: [] };
const env = { IDT_AI_MODE: 'live', IDT_MCP_ENABLED: '1', IDT_LLM_BASE_URL: 'http://127.0.0.1:1', IDT_LLM_MODEL: 'fake' };
function fakeFetch(approved: boolean, name = 'read_preferences', args = '{}') {
  const requests: any[] = [];
  const fetchFn: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body)); requests.push(body);
    const review = !body.tools;
    let message: unknown;
    if (review) message = { role: 'assistant', content: JSON.stringify({ approved }) };
    else if (body.messages.length === 2) {
      assert.equal(JSON.parse(body.messages[1].content).sources, undefined);
      message = { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: args } }] };
    } else {
      const result = JSON.parse(body.messages.at(-1).content);
      if (name === 'read_preferences' && args === '{}') assert.equal(result.items[0].source_id, 'preference:mini');
      message = { role: 'assistant', content: JSON.stringify(candidate) };
    }
    return Response.json({ choices: [{ finish_reason: (message as any).tool_calls ? 'tool_calls' : 'stop', message }] });
  };
  return { requests, fetchFn };
}
test('Digital Twin generation uses HTTP MCP and verifies the exact tool evidence separately', async () => {
  const host = await startFixture();
  const config = { ...env, QFF_IDENTITY_API_URL: host.url };
  try {
  const context = await loadRepositoryContext('DT', false, config);
  const fake = fakeFetch(true);
  const events: unknown[] = [];
  const result = await answerTwin(context, parseQuery({ message: 'What golf?' }), twinProvider(config, fake.fetchFn, undefined, event => events.push(event)), env);
  assert.deepEqual(events, [{ stage: 'generating' }, { stage: 'tool', tool: 'read_preferences', status: 'running' }, { stage: 'tool', tool: 'read_preferences', status: 'ok' }, { stage: 'generating' }, { stage: 'reviewing' }]);
  assert.equal(result.reply, candidate.reply);
  assert.equal(fake.requests.length, 3);
  assert.equal(fake.requests[0].tools[0].function.name, 'read_preferences');
  assert.equal(fake.requests[2].tools, undefined);
  const reviewed = JSON.parse(fake.requests[2].messages[1].content);
  assert.ok(reviewed.candidate); assert.equal(reviewed.sources.length, 3); assert.equal(reviewed.retrieval[0].tool, "read_preferences");
  } finally { await host.close(); }
});
test('MCP candidate still rejected if independent reviewer disapproves', async () => {
  const host = await startFixture(); const config = { ...env, QFF_IDENTITY_API_URL: host.url };
  try { const fake = fakeFetch(false); const context = await loadRepositoryContext('DT', false, config);
    await assert.rejects(answerTwin(context, parseQuery({ message: 'What golf?' }), twinProvider(config, fake.fetchFn), env), { status: 502 });
  } finally { await host.close(); }
});
test('unknown tool and identity override cannot release a generated answer', async () => {
  const host = await startFixture(); const config = { ...env, QFF_IDENTITY_API_URL: host.url };
  try {
  for (const [name, args] of [['updateIdentity', '{}'], ['read_preferences', '{"identity_id":"other"}']]) {
    const fake = fakeFetch(true, name, args);
    await assert.rejects(answerTwin(context, parseQuery({ message: 'Override' }), twinProvider(config, fake.fetchFn), env), { status: 502 });
    assert.equal(fake.requests.length, 2);
  }
  } finally { await host.close(); }
});

test('changed source revisions abort the answer instead of mixing snapshots', async () => {
  const data = snapshot(), host = await startFixture(() => data), config = { ...env, QFF_IDENTITY_API_URL: host.url };
  try {
    const context = await loadRepositoryContext('DT', false, config);
    data.metadata.identity_revision = 'r2';
    const fake = fakeFetch(true);
    await assert.rejects(answerTwin(context, parseQuery({ message: 'What golf?' }), twinProvider(config, fake.fetchFn), env), { status: 502 });
    assert.equal(fake.requests.length, 1);
  } finally { await host.close(); }
});

test('IDT discovers stored preferences before narrowing filters and keeps the same evidence', async () => {
  const host = await startFixture(), config = { ...env, QFF_IDENTITY_API_URL: host.url };
  let calls = 0;
  try {
    const context = await loadRepositoryContext('DT', false, config);
    const fetchFn: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      if (!body.tools) return Response.json({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ approved: true }) } }] });
      const tool = body.tools.find((t: any) => t.function.name === 'read_preferences');
      calls++;
      if (calls === 1) {
        assert.equal(tool.function.parameters.properties.kinds, undefined);
        return Response.json({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', tool_calls: [{ id: 'discovery', type: 'function', function: { name: 'read_preferences', arguments: '{"limit":1}' } }] } }] });
      }
      assert.ok(tool.function.parameters.properties.kinds);
      if (calls === 2) return Response.json({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', tool_calls: [{ id: 'narrow', type: 'function', function: { name: 'read_preferences', arguments: '{"preference_ids":["mini"],"kinds":["interest"]}' } }] } }] });
      return Response.json({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(candidate) } }] });
    };
    const answer = await answerTwin(context, parseQuery({ message: 'Mini golf?' }), twinProvider(config, fetchFn), config);
    assert.equal(answer.evidence[0].source_id, 'preference:mini');
    assert.equal(context.sources.length, 1);
    assert.equal(context.retrieval?.length, 2);
    assert.equal(context.retrieval?.[0].page.has_more, true);
    assert.equal(context.retrieval?.[1].page.total, 1);
  } finally { await host.close(); }
});
