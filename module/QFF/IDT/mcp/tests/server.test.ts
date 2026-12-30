import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectRepository, readTool } from '../repository-mcp-client.ts';
import { snapshot, startFixture } from './http-fixture.ts';

test('HTTP tool discovery, stored-field filters, pagination, missing values and strict arguments', async () => {
  const host = await startFixture();
  const signal = AbortSignal.timeout(10000), env = { QFF_IDENTITY_API_URL: host.url };
  const a = await connectRepository('DT', false, signal, env), b = await connectRepository('OT', false, signal, env);
  try {
    assert.deepEqual((await a.client.listTools()).tools.map(t => t.name), ['read_preferences', 'read_profile', 'read_observations']);
    const first = await readTool(a.client, 'read_preferences', { limit: 1, kinds: ['interest'] }, signal);
    assert.equal(first.data.items.length, 1); assert.equal(first.data.page.total, 2); assert.equal(first.data.page.next_offset, 1);
    const second = await readTool(a.client, 'read_preferences', { limit: 1, offset: 1, kinds: ['interest'] }, signal);
    assert.equal(second.sources[0].id, 'preference:screen'); assert.equal(second.data.page.has_more, false);
    const want = await readTool(a.client, 'read_preferences', { kinds: ['want'] }, signal);
    assert.equal('want_type' in want.data.items[0], false);
    assert.deepEqual((want.data.items[0] as any).personas, []);
    const goals = await readTool(a.client, 'read_preferences', { want_type: 'goal' }, signal); assert.equal(goals.data.page.total, 0);
    const other = await readTool(b.client, 'read_preferences', {}, signal); assert.equal(other.data.metadata.identity_id, 'OT');
    for (const args of [{ identity_id: 'OT' }, { category: 'food' }, { limit: 101 }, { offset: -1 }]) {
      assert.equal((await a.client.callTool({ name: 'read_preferences', arguments: args })).isError, true);
    }
    assert.equal((await a.client.callTool({ name: 'update_preference', arguments: {} })).isError, true);
    assert.equal((await a.client.callTool({ name: 'read_profile', arguments: { fields: ['age'] } })).isError, true);
    assert.equal((await readTool(a.client, 'read_observations', {}, signal)).data.items.length, 0);
  } finally { await a.close(); await b.close(); await host.close(); }
});
test('research registry exposes preferences only and output schema rejects malformed stored values', async () => {
  const data = snapshot(), host = await startFixture(() => data), signal = AbortSignal.timeout(10000);
  const session = await connectRepository('DT', 'research', signal, { QFF_IDENTITY_API_URL: host.url });
  try {
    assert.deepEqual((await session.client.listTools()).tools.map(t => t.name), ['read_preferences']);
    assert.equal((await session.client.callTool({ name: 'read_observations', arguments: {} })).isError, true);
    data.preferences[0].personas[0].affinity = 2;
    await assert.rejects(readTool(session.client, 'read_preferences', {}, signal));
  } finally { await session.close(); await host.close(); }
});
