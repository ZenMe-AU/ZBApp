import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createExpertStore, expertStorage, type ExpertStorageCall } from './agents.ts';

test('Legacy migration retries safely, keeps source files, then CRUD uses only Repository API', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'expert-migrate-')); t.after(() => rm(folder, { recursive: true, force: true }));
  const saved = { version: 1, expert_id: randomUUID(), name: 'Synthetic expert', definition: 'Find diaper buyers.', revision: 4, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' };
  const original = JSON.stringify({ ...saved, purpose: 'Old context' }), path = join(folder, `${saved.expert_id}.json`); await writeFile(path, original);
  const calls: string[] = []; let unavailable = true;
  const call: ExpertStorageCall = async (method, suffix, body) => {
    calls.push(`${method} ${suffix}`);
    if (unavailable) throw new Error('Synthetic unavailable repository');
    if (suffix === '/import') { assert.deepEqual(body, saved); return { imported: true }; }
    if (method === 'DELETE') { assert.deepEqual(body, { expected_revision: 4 }); return { deleted: true }; }
    if (method === 'GET' && !suffix) return { agents: [{ ...saved, match_threshold: 80 }] };
    return { ...saved, match_threshold: 80 };
  };
  const store = createExpertStore(call, folder);
  await assert.rejects(store.listAgents(), /unavailable/); assert.equal(await readFile(path, 'utf8'), original);
  unavailable = false;
  assert.equal((await store.listAgents())[0].match_threshold, 80);
  await store.openAgent(saved.expert_id); await store.saveAgent(saved); await store.deleteAgent(saved.expert_id, 4);
  assert.deepEqual(calls, ['POST /import', 'POST /import', 'GET ', `GET /${saved.expert_id}`, 'POST ', `DELETE /${saved.expert_id}`]);
  assert.equal(await readFile(path, 'utf8'), original);
  await assert.rejects(store.openAgent('../outside'), { status: 400 });
});
test('A corrupt legacy file prevents partial migration and is preserved', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'expert-invalid-')); t.after(() => rm(folder, { recursive: true, force: true }));
  const path = join(folder, `${randomUUID()}.json`); await writeFile(path, '{broken'); let calls = 0;
  const store = createExpertStore(async () => { calls++; return {}; }, folder);
  await assert.rejects(store.listAgents(), { status: 500 }); assert.equal(calls, 0); assert.equal(await readFile(path, 'utf8'), '{broken');
});
test('Repository transport restricts fixture access and preserves status errors', async () => {
  let calls = 0;
  const fake: typeof fetch = async (url, init) => { calls++; assert.equal(String(url), 'http://127.0.0.1:7182/api/v1/expert/configurations'); assert.equal(init?.redirect, 'error'); return Response.json({ error: 'Revision conflict' }, { status: 409 }); };
  await assert.rejects(expertStorage({ QFF_REPOSITORY_API_URL: 'https://outside.example' }, fake)('GET', ''), { status: 503 }); assert.equal(calls, 0);
  await assert.rejects(expertStorage({}, fake)('POST', '', {}), { status: 409 });
});
