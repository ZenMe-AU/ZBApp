import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { refreshPending } from './worker.ts';
import { embeddingProvider } from './provider.ts';
import { ApiError } from './http.ts';
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const model = { name: 'synthetic', version: '1', dimensions: 2 };
const source = { identity_id: 'AA', revision: hash('revision'), sources: [{ source_id: 'preference:p1', source_type: 'preference', text: 'Golf', input_hash: hash('Golf'), source_revision: hash('preference') }] };
test('worker reuses vectors, skips edits during generation, removes deleted identities and retains failed jobs', async () => {
  const writes: any[] = []; let previous: any = { model, records: [] }, revision: string | null = source.revision;
  const repo = async (path: string, body?: unknown) => {
    if (path.endsWith('/status')) return { jobs: [{ identity_id: 'AA', revision, token: 'token', status: 'pending' }] };
    if (path.includes('/embeddings/')) return previous;
    writes.push({ path, body }); return {};
  };
  let generations = 0; const provider = { model, async embed() { generations++; return [[1, 2]]; } };
  assert.equal((await refreshPending(repo, async () => source, provider)).completed, 1);
  previous = { model, records: writes[0].body.records }; writes.length = 0;
  assert.equal((await refreshPending(repo, async () => source, provider)).reused, 1); assert.equal(generations, 1);
  let reads = 0; writes.length = 0;
  assert.equal((await refreshPending(repo, async () => ++reads === 1 ? source : { ...source, revision: hash('new') }, provider)).superseded, 1);
  assert.equal(writes.length, 0);
  previous = { model, records: [] };
  assert.equal((await refreshPending(repo, async () => source, { model, async embed() { throw new Error('PRIVATE_KEY'); } })).failed, 1);
  assert.equal(writes[0].body.reason, 'provider'); assert.doesNotMatch(JSON.stringify(writes), /PRIVATE_KEY/);
  writes.length = 0; revision = null;
  assert.equal((await refreshPending(repo, async () => { throw new ApiError(404); }, provider)).completed, 1);
  assert.deepEqual(writes[0].body.records, []);
});
test('embedding adapter validates batch indices and dimensions and never leaks provider error bodies', async () => {
  const env = { EMBEDDING_BASE_URL: 'http://127.0.0.1:9999/v1', EMBEDDING_MODEL: 'synthetic', EMBEDDING_DIMENSIONS: '2' };
  const provider = await embeddingProvider(env, async () => new Response(JSON.stringify({ data: [{ index: 1, embedding: [3, 4] }, { index: 0, embedding: [1, 2] }] })));
  assert.deepEqual(await provider.embed(['Golf', 'Tennis']), [[1, 2], [3, 4]]);
  const invalid = await embeddingProvider(env, async () => new Response(JSON.stringify({ data: [{ index: 0, embedding: [1] }] })));
  await assert.rejects(invalid.embed(['Golf']));
  const failed = await embeddingProvider(env, async () => new Response('PRIVATE_KEY', { status: 429 }));
  await assert.rejects(failed.embed(['Golf']), e => e instanceof Error && /429/.test(e.message) && !/PRIVATE_KEY/.test(e.message));
});
