import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { listResearch, openResearch, parseSave, resultStorage, saveResearch, type SaveRequest, type StoredSnapshot, type StorageCall } from './saved-research.ts';
const request = (): SaveRequest => ({ definition_id: randomUUID(), snapshot_id: randomUUID(), name: 'Hiking research', expected_revision: 0,
  payload: { version: 1, criteria: 'Hiking', steps: [{ operation: 'search', criteria: 'Hiking', completed_at: '2026-12-08T00:00:00Z', result: { request_id: randomUUID(), complete: true, total_identities: 0, findings: [] } }] } });
function repository() {
  const values = new Map<string, StoredSnapshot>(); let writes = 0;
  const call: StorageCall = async (method, id, body: any) => {
    if (method === 'PUT') { writes++; if (!values.has(id)) values.set(id, { snapshot_id: id, definition_id: body.definition_id, created_at: '2026-12-08T00:00:00Z', payload: structuredClone(body.payload) }); }
    return values.get(id)!;
  };
  return { call, values, writes: () => writes };
}
test('definition JSON links durable results, retries deduplicate and stale saves cannot overwrite later versions', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'expert-definition-')); t.after(() => rm(folder, { recursive: true, force: true }));
  const repo = repository(), first = request();
  const saved = await saveResearch(first, repo.call, folder);
  assert.equal(saved.revision, 1); assert.deepEqual(await saveResearch(first, repo.call, folder), saved); assert.equal(repo.writes(), 1);
  const second = { ...first, snapshot_id: randomUUID(), expected_revision: 1, payload: { ...first.payload, criteria: 'Hiking and camping' } };
  assert.equal((await saveResearch(second, repo.call, folder)).revision, 2);
  assert.equal((await openResearch(first.definition_id, first.snapshot_id, repo.call, folder)).snapshot.payload.criteria, 'Hiking');
  assert.equal((await openResearch(first.definition_id, undefined, repo.call, folder)).snapshot.payload.criteria, 'Hiking and camping');
  await assert.rejects(saveResearch({ ...second, snapshot_id: randomUUID() }, repo.call, folder), { status: 409 });
  await assert.rejects(saveResearch({ ...first, name: 'Different content' }, repo.call, folder), { status: 409 });
  await assert.rejects(openResearch(first.definition_id, randomUUID(), repo.call, folder), { status: 404 });
  assert.equal((await listResearch(folder)).length, 1);
  const json = await readFile(join(folder, `${first.definition_id}.json`), 'utf8'); assert.doesNotMatch(json, /findings|evidence/);
});
test('storage failure never publishes a definition; retry recovers a results-first interrupted publish', async t => {
  const root = await mkdtemp(join(tmpdir(), 'expert-interrupted-')); t.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, 'definitions'), input = request(), repo = repository();
  await assert.rejects(saveResearch(input, async () => { throw new Error('Storage offline'); }, folder));
  assert.deepEqual(await listResearch(folder), []);
  await assert.rejects(saveResearch(input, async (...args) => { const result = await repo.call(...args); await writeFile(folder, 'blocked'); return result; }, folder));
  assert.equal(repo.values.size, 1); await rm(folder);
  assert.equal((await saveResearch(input, repo.call, folder)).revision, 1); assert.equal(repo.values.size, 1);
});
test('invalid paths and foreign snapshots are rejected; storage connection errors never leak provider data', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'expert-boundary-')); t.after(() => rm(folder, { recursive: true, force: true }));
  assert.throws(() => parseSave({ ...request(), definition_id: '../identity' }), { status: 400 });
  await assert.rejects(openResearch('../identity', undefined, repository().call, folder), { status: 400 });
  const input = request(); await assert.rejects(saveResearch(input, async () => ({ snapshot_id: input.snapshot_id, definition_id: randomUUID(), created_at: '', payload: input.payload }), folder), { status: 502 });
  let called = false;
  await assert.rejects(resultStorage({ QFF_REPOSITORY_API_URL: 'https://example.com' }, async () => { called = true; return new Response(); })('GET', randomUUID()), { status: 503 }); assert.equal(called, false);
  await assert.rejects(resultStorage({}, async () => new Response('SECRET_INTERNAL_ERROR', { status: 500 }))('GET', randomUUID()), error => !String(error).includes('SECRET_INTERNAL_ERROR'));
});
