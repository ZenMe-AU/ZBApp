import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { dispatchChanges, indexSource, type ChangeBatch } from './index-changes.ts';

test('minute reconciliation coalesces direct edits, preserves lost acknowledgements, isolates sources and captures deletes', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'qff-index-source-')); t.after(() => rm(temp, { recursive: true, force: true }));
  const root = join(temp, 'identities'), checkpoint = join(temp, 'state.json'); await mkdir(join(root, 'AA'), { recursive: true });
  const save = (kind: string, value: unknown) => writeFile(join(root, 'AA', `AA-${kind}.json`), JSON.stringify(value));
  await save('identity', { identity_id: 'AA', name: 'Synthetic', details: [] });
  const preferences = [{ preference_id: 'p1', keyword: 'sport', definition: 'Golf', kind: 'interest', personas: [{ persona: '', affinity: 1 }] }];
  const put = () => save('properties', { identity_id: 'AA', preferences: [...preferences,
    { preference_id: 'wish', kind: 'want', want_type: 'wish', keyword: 'Screen golf', definition: 'I wish I could try screen golf', personas: [] },
    { preference_id: 'private', kind: 'value', keyword: 'NOT_INDEXED', definition: 'NOT_INDEXED' }] }); await put();
  await save('buddy', { secret: 'NOT_INDEXED' });
  let source = await indexSource('AA', root); assert.doesNotMatch(JSON.stringify(source), /NOT_INDEXED/);
  assert(source.sources.some(s => s.source_id === 'preference:wish' && s.source_type === 'preference'));
  const first = source.sources.find(s => s.source_type === 'preference')!;
  preferences[0].personas[0].affinity = -1; await put();
  source = await indexSource('AA', root); const changed = source.sources.find(s => s.source_type === 'preference')!;
  assert.equal(first.input_hash, changed.input_hash); assert.notEqual(first.source_revision, changed.source_revision);
  const sent: ChangeBatch[] = [];
  await assert.rejects(dispatchChanges(async batch => { sent.push(batch); throw new Error('lost ack'); }, root, checkpoint));
  assert((JSON.parse(await readFile(checkpoint, 'utf8'))).pending);
  preferences[0].definition = 'Tennis'; await put(); preferences[0].definition = 'Swimming'; await put();
  await dispatchChanges(async batch => { sent.push(batch); }, root, checkpoint);
  assert.deepEqual(sent[0], sent[1]);
  await dispatchChanges(async batch => { sent.push(batch); }, root, checkpoint);
  assert.equal(sent[2].sequence, 2); assert.equal(sent[2].changes.length, 1);
  assert.equal(sent[2].changes[0].revision, (await indexSource('AA', root)).revision);
  assert.equal((await dispatchChanges(async () => { throw new Error('No changes expected'); }, root, checkpoint)).sent, 0);
  await rm(join(root, 'AA'), { recursive: true }); await dispatchChanges(async batch => { sent.push(batch); }, root, checkpoint);
  assert.deepEqual(sent[3].changes, [{ identity_id: 'AA', revision: null }]);
  await rm(root, { recursive: true }); await assert.rejects(dispatchChanges(async () => {}, root, checkpoint));
});

test('an unreadable identity invalidates its index without blocking healthy identity notifications', async t => {
  const root = await mkdtemp(join(tmpdir(), 'qff-invalid-index-')); t.after(() => rm(root, { recursive: true, force: true }));
  for (const id of ['AA', 'BB']) {
    await mkdir(join(root, id));
    await writeFile(join(root, id, `${id}-identity.json`), JSON.stringify({ identity_id: id, name: id }));
    await writeFile(join(root, id, `${id}-properties.json`), id === 'AA' ? JSON.stringify({ identity_id: id, preferences: [] }) : 'broken json');
  }
  const batches: ChangeBatch[] = [];
  await dispatchChanges(async b => { batches.push(b); }, root, join(root, '.checkpoint'));
  assert.deepEqual(batches[0].changes.map(c => c.identity_id), ['AA', 'BB']);
  assert(batches[0].changes.every(c => c.revision !== null));
  await writeFile(join(root, 'BB', 'BB-properties.json'), JSON.stringify({ identity_id: 'BB', preferences: [] }));
  await dispatchChanges(async b => { batches.push(b); }, root, join(root, '.checkpoint'));
  assert.equal(batches[1].changes.length, 1); assert.equal(batches[1].changes[0].identity_id, 'BB');
});
