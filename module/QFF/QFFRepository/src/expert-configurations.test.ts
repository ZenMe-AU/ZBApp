import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readExpert, listExperts, saveExpert, deleteExpert, importExpert, seedDemoExperts } from './expert-configurations.ts';
import { Bool, Field, Int32, Schema, Utf8 } from 'apache-arrow';
import { openDataset } from './repository.ts';
const input = () => ({ expert_id: randomUUID(), expected_revision: 0, name: 'Synthetic housing expert', definition: 'Find people who want to buy an apartment.', match_threshold: 50 });
test('Experts persist in the existing Lance dataset across processes, update safely and delete without resurrection', async t => {
  const path = await mkdtemp(join(tmpdir(), 'expert-db-')); t.after(() => rm(path, { recursive: true, force: true }));
  const db = await openDataset(path), runs = await db.openTable('runs'), before = await runs.countRows();
  const request = input(); const [first, retry] = await Promise.all([saveExpert(request, path), saveExpert(request, path)]);
  assert.deepEqual(first, retry); assert.equal(first.revision, 1); assert.equal(first.match_threshold, 50);
  assert.equal((await listExperts(path)).length, 1);
  const script = `import { readExpert } from ${JSON.stringify(new URL('./expert-configurations.ts', import.meta.url).href)}; console.log(JSON.stringify(await readExpert(process.env.TEST_EXPERT_ID, process.env.TEST_DATASET_PATH)));`;
  const reopened = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TEST_EXPERT_ID: first.expert_id, TEST_DATASET_PATH: path }, encoding: 'utf8' }));
  assert.deepEqual(reopened, first);
  const changed = await saveExpert({ ...request, expected_revision: 1, match_threshold: 100 }, path);
  assert.equal(changed.revision, 2); assert.equal(changed.created_at, first.created_at); assert.equal(changed.match_threshold, 100);
  await assert.rejects(saveExpert({ ...request, name: 'Stale overwrite' }, path), { status: 409 });
  await assert.rejects(deleteExpert(first.expert_id, 1, path), { status: 409 });
  assert.deepEqual(await deleteExpert(first.expert_id, 2, path), { deleted: true });
  assert.deepEqual(await deleteExpert(first.expert_id, 2, path), { deleted: true });
  await assert.rejects(readExpert(first.expert_id, path), { status: 404 });
  assert.deepEqual(await listExperts(path), []);
  assert.deepEqual(await importExpert(first, path), { imported: false });
  assert.deepEqual(await listExperts(path), []);
  await assert.rejects(saveExpert(request, path), { status: 409 });
  const stored = await (await db.openTable('expert_configurations')).query().toArray();
  assert.equal(stored.length, 1); assert.equal(stored[0].name, null); assert.equal(stored[0].definition, null);
  assert.equal('purpose' in stored[0], false); assert.equal(stored[0].match_threshold, null);
  assert.equal('payload_json' in stored[0], false);
  assert.equal(await runs.countRows(), before);
});
test('Legacy import preserves IDs, fields and revisions; retries never overwrite DB updates', async t => {
  const path = await mkdtemp(join(tmpdir(), 'expert-import-')); t.after(() => rm(path, { recursive: true, force: true }));
  const { expected_revision, match_threshold, ...fields } = input();
  const old = { ...fields, version: 1, expert_type: 'Property', revision: 7, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' };
  assert.deepEqual(await importExpert({ ...old, purpose: 'Retired context' }, path), { imported: true });
  assert.deepEqual(await readExpert(old.expert_id, path), { ...old, match_threshold: 80 });
  const next = await saveExpert({ expert_id: old.expert_id, expected_revision: 7, name: 'Renamed', definition: old.definition, match_threshold: 50 }, path);
  assert.equal(next.revision, 8); assert.equal('purpose' in next, false); assert.equal(next.expert_type, old.expert_type);
  await importExpert(old, path); assert.deepEqual(await readExpert(old.expert_id, path), next);
  const writes = await Promise.allSettled([saveExpert({ ...fields, expected_revision: 8, name: 'One' }, path), saveExpert({ ...fields, expected_revision: 8, name: 'Two' }, path)]);
  assert.equal(writes.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(writes.filter(r => r.status === 'rejected' && r.reason.status === 409).length, 1);
});
test('Invalid IDs, thresholds and content are rejected before storage', async () => {
  for (const patch of [{ expert_id: "x' OR 1=1" }, { match_threshold: -1 }, { match_threshold: 101 }, { match_threshold: '80' }, { match_threshold: 0.5 }, { name: '' }, { definition: 'x'.repeat(6001) }, { expected_revision: -1 }]) await assert.rejects(saveExpert({ ...input(), ...patch }), { status: 400 });
  await assert.rejects(readExpert('../outside'), { status: 400 });
  await assert.rejects(deleteExpert('../outside', 1), { status: 400 });
  await assert.rejects(importExpert({ ...input(), revision: 1 }), { status: 400 });
});

test('Existing Expert table drops only purpose and preserves revisions, settings and deletion markers', async t => {
  const path = await mkdtemp(join(tmpdir(), 'expert-purpose-')); t.after(() => rm(path, { recursive: true, force: true }));
  const db = await openDataset(path);
  const active = await saveExpert({ ...input(), expert_type: 'Legacy' }, path);
  const removed = await saveExpert(input(), path);
  await deleteExpert(removed.expert_id, removed.revision, path);
  const table = await db.openTable('expert_configurations');
  const columns = (await table.schema()).fields.map(field => field.name);
  const before = await table.query().toArray();
  await table.addColumns([{ name: 'purpose', valueSql: "CAST('Retired context' AS STRING)" }]);
  const [list, reopened] = await Promise.all([listExperts(path), readExpert(active.expert_id, path)]);
  assert.deepEqual(list, [active]); assert.deepEqual(reopened, active);
  const migrated = await db.openTable('expert_configurations');
  assert.deepEqual((await migrated.schema()).fields.map(field => field.name), columns);
  assert.deepEqual(await migrated.query().toArray(), before);
  assert.deepEqual(await importExpert(removed, path), { imported: false });
  const updated = await saveExpert({ ...active, expected_revision: 1, purpose: 'Old client', match_threshold: 0 }, path);
  assert.equal('purpose' in updated, false); assert.equal(updated.match_threshold, 0);
  assert.deepEqual(await readExpert(active.expert_id, path), updated);
});

test('Legacy payload migration preserves fields, tombstones and concurrent reads, and resumes after columns were added', async t => {
  for (const interrupted of [false, true]) {
    const path = await mkdtemp(join(tmpdir(), 'expert-columns-')); t.after(() => rm(path, { recursive: true, force: true }));
    const db = await openDataset(path);
    const { expected_revision, ...values } = input();
    const config = { ...values, version: 1, revision: 3, expert_type: 'Legacy', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' };
    const deletedId = randomUUID();
    const store = await db.createTable('expert_configurations', [
      { expert_id: config.expert_id, revision: 3, deleted: false, payload_json: JSON.stringify({ ...config, purpose: 'Old context' }) },
      { expert_id: deletedId, revision: 2, deleted: true, payload_json: '' },
    ], { schema: new Schema([new Field('expert_id', new Utf8(), false), new Field('revision', new Int32(), false), new Field('deleted', new Bool(), false), new Field('payload_json', new Utf8(), false)]) });
    if (interrupted) await store.addColumns(['name', 'purpose'].map(name => ({ name, valueSql: 'CAST(NULL AS STRING)' })));
    const [listed, read] = await Promise.all([listExperts(path), readExpert(config.expert_id, path)]);
    assert.deepEqual(listed, [config]); assert.deepEqual(read, config);
    const reopened = await db.openTable('expert_configurations');
    assert.equal((await reopened.schema()).fields.some(field => ['payload_json', 'purpose'].includes(field.name)), false);
    const rows = await reopened.query().toArray();
    assert.equal(rows.find(row => row.expert_id === config.expert_id).name, config.name);
    assert.equal(rows.find(row => row.expert_id === deletedId).name, null);
    const { expert_id, ...rest } = config;
    assert.deepEqual(await importExpert({ ...rest, expert_id: deletedId }, path), { imported: false });
    const updated = await saveExpert({ ...values, name: 'Updated after migration', expected_revision: 3 }, path);
    assert.equal(updated.revision, 4);
    await deleteExpert(updated.expert_id, 4, path);
    assert.deepEqual(await listExperts(path), []);
  }
});
test('Invalid legacy payload stops migration without removing original data', async t => {
  const path = await mkdtemp(join(tmpdir(), 'expert-invalid-')); t.after(() => rm(path, { recursive: true, force: true }));
  const db = await openDataset(path);
  await db.createTable('expert_configurations', [{ expert_id: randomUUID(), revision: 1, deleted: false, payload_json: '{invalid' }]);
  await assert.rejects(listExperts(path), SyntaxError);
  const stored = await (await db.openTable('expert_configurations')).query().toArray();
  assert.equal(stored[0].payload_json, '{invalid'); assert.equal('name' in stored[0], false);
});

test('Empty and deleted-only legacy tables migrate without inventing configurations', async t => {
  for (const deletedOnly of [false, true]) {
    const path = await mkdtemp(join(tmpdir(), 'expert-empty-')); t.after(() => rm(path, { recursive: true, force: true }));
    const db = await openDataset(path);
    const store = await db.createEmptyTable('expert_configurations', new Schema([
      new Field('expert_id', new Utf8(), false), new Field('revision', new Int32(), false),
      new Field('deleted', new Bool(), false), new Field('payload_json', new Utf8(), false),
    ]));
    if (deletedOnly) await store.add([{ expert_id: randomUUID(), revision: 2, deleted: true, payload_json: '' }]);
    assert.deepEqual(await listExperts(path), []);
    assert.equal((await (await db.openTable('expert_configurations')).schema()).fields.some(field => field.name === 'payload_json'), false);
    const saved = await saveExpert(input(), path);
    assert.deepEqual(await readExpert(saved.expert_id, path), saved);
  }
});

test('demo Experts populate a fresh dataset and preserve local edits, additions and deletions', async t => {
  const path = await mkdtemp(join(tmpdir(), 'qff-demo-experts-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  await seedDemoExperts(path);
  const initial = await listExperts(path);
  assert.deepEqual(initial.map(e => e.name), ['Property Experts', 'test', 'saving', 'brisbane friend']);
  const [first, second, ...others] = initial;
  assert.match(first.definition, /Brisbane CBD/);
  assert.equal(first.match_threshold, 80);
  const edited = await saveExpert({ ...first, name: 'Local edit', match_threshold: 50, expected_revision: first.revision }, path);
  const local = await saveExpert(input(), path);
  await deleteExpert(second.expert_id, second.revision, path);
  await seedDemoExperts(path);
  assert.deepEqual(new Set(await listExperts(path)), new Set([edited, local, ...others]));
});
