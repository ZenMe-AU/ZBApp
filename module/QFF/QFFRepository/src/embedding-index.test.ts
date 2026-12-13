import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { acceptChanges, commitEmbeddings, failRefresh, indexStatus, readEmbeddings, searchEmbeddings } from './embedding-index.ts';

test('durable batches deduplicate and serialize vector publication; newer edits, model changes and deletes stay isolated', async t => {
  const path = await mkdtemp(join(tmpdir(), 'qff-index-')); t.after(() => rm(path, { recursive: true, force: true }));
  const stream_id = randomUUID(), rev = 'a'.repeat(64), next = 'b'.repeat(64), model = { name: 'synthetic', version: '1', dimensions: 2 };
  const batch = (sequence: number, revision: string | null) => ({ stream_id, batch_id: randomUUID(), sequence, changes: [{ identity_id: 'AA', revision }] });
  const first = batch(1, rev); await acceptChanges(first, path); assert.equal((await acceptChanges(first, path)).duplicate, true);
  await assert.rejects(acceptChanges({ ...first, changes: [{ identity_id: 'AA', revision: next }] }, path), { status: 409 });
  const token = (await indexStatus(path)).jobs[0].token;
  const records = [{ source_id: 'preference:p1', source_type: 'preference', source_revision: rev, input_hash: rev, vector: [0.1, 0.2] }];
  const body = { token, revision: rev, model, records };
  await assert.rejects(commitEmbeddings('BB', body, path), { status: 409 });
  await commitEmbeddings('AA', body, path); assert.equal((await commitEmbeddings('AA', body, path)).duplicate, true);
  assert.equal((await indexStatus(path)).stale, false); assert.equal((await readEmbeddings('AA', path)).records.length, 1);
  assert.equal((await readEmbeddings('BB', path)).records.length, 0);
  await acceptChanges(batch(2, next), path); await assert.rejects(commitEmbeddings('AA', body, path), { status: 409 });
  const token2 = (await indexStatus(path)).jobs[0].token;
  await failRefresh('AA', { token: token2, reason: 'provider' }, path);
  assert.equal((await readEmbeddings('AA', path)).stale, true); assert.equal((await readEmbeddings('AA', path)).records.length, 1);
  await commitEmbeddings('AA', { token: token2, revision: next, model: { ...model, version: '2', dimensions: 3 }, records: [{ ...records[0], vector: [1, 2, 3] }] }, path);
  assert.equal((await readEmbeddings('AA', path)).model?.dimensions, 3);
  await acceptChanges(batch(3, null), path); const deleted = (await indexStatus(path)).jobs[0];
  await commitEmbeddings('AA', { token: deleted.token, revision: null, model, records: [] }, path);
  assert.equal((await readEmbeddings('AA', path)).records.length, 0); assert.equal((await indexStatus(path)).stale, false);
  assert.throws(() => acceptChanges({ ...batch(4, rev), changes: [{ identity_id: "AA' OR 1=1", revision: rev }] }, path), { status: 400 });
  assert.throws(() => commitEmbeddings('AA', { ...body, records: [{ ...records[0], vector: [NaN, 1] }] }, path), { status: 400 });
});

test('multiple identities share one model table without merging identical source IDs', async t => {
  const path = await mkdtemp(join(tmpdir(), 'qff-shared-vectors-')); t.after(() => rm(path, { recursive: true, force: true }));
  const revision = 'a'.repeat(64);
  await acceptChanges({ stream_id: randomUUID(), batch_id: randomUUID(), sequence: 1, changes: ['AA', 'BB'].map(identity_id => ({ identity_id, revision })) }, path);
  for (const job of (await indexStatus(path)).jobs) await commitEmbeddings(job.identity_id, { token: job.token, revision, model: { name: 'synthetic', version: '1', dimensions: 2 }, records: [{ source_id: 'preference:1', source_type: 'preference', source_revision: revision, input_hash: revision, vector: [1, 2] }] }, path);
  assert.equal((await readEmbeddings('AA', path)).records.length, 1);
  assert.equal((await readEmbeddings('BB', path)).records.length, 1);
});

test('preference-only vector search excludes attributes without changing the shared index', async t => {
  const path = await mkdtemp(join(tmpdir(), 'qff-preference-vectors-')); t.after(() => rm(path, { recursive: true, force: true }));
  const revision = 'a'.repeat(64), model = { name: 'synthetic', version: '1', dimensions: 2 };
  await acceptChanges({ stream_id: randomUUID(), batch_id: randomUUID(), sequence: 1, changes: [{ identity_id: 'AA', revision }] }, path);
  const token = (await indexStatus(path)).jobs[0].token;
  const records = [
    { source_id: 'identity:location', source_type: 'identity', source_revision: revision, input_hash: revision, vector: [1, 0] },
    { source_id: 'preference:study', source_type: 'preference', source_revision: revision, input_hash: revision, vector: [0, 1] },
  ];
  await commitEmbeddings('AA', { token, revision, model, records }, path);
  assert.deepEqual((await searchEmbeddings({ model, vector: [1, 0], source_type: 'preference' }, path)).identities[0].source_ids, ['preference:study']);
  assert.equal((await searchEmbeddings({ model, vector: [1, 0] }, path)).identities[0].source_ids.length, 2);
  assert.equal((await readEmbeddings('AA', path)).records.length, 2);
  assert.throws(() => searchEmbeddings({ model, vector: [1, 0], source_type: "preference' OR 1=1" }, path), { status: 400 });
});

test('exact cosine search ranks all current identities; stale, deleted and different-model vectors cannot enter results', async t => {
  const path = await mkdtemp(join(tmpdir(), 'qff-vector-search-')); t.after(() => rm(path, { recursive: true, force: true }));
  const revision='a'.repeat(64), model={name:'synthetic',version:'1',dimensions:2}, stream_id=randomUUID();
  await acceptChanges({stream_id,batch_id:randomUUID(),sequence:1,changes:['AA','BB','CC'].map(identity_id=>({identity_id,revision}))},path);
  for(const job of (await indexStatus(path)).jobs) {
    await commitEmbeddings(job.identity_id,{token:job.token,revision,model:job.identity_id==='CC'?{...model,version:'other'}:model,records:[{source_id:'preference:shared',source_type:'preference',source_revision:revision,input_hash:revision,vector:job.identity_id==='BB'?[1,0]:[0,1]}]},path);
  }
  const result=await searchEmbeddings({model,vector:[1,0]},path);
  assert.deepEqual(result.identities.map(r=>r.identity_id),['BB','AA']);
  assert.deepEqual(result.identities.map(r=>r.source_ids),[['preference:shared'],['preference:shared']]);
  assert(result.identities[0].distance<result.identities[1].distance);
  await acceptChanges({stream_id,batch_id:randomUUID(),sequence:2,changes:[{identity_id:'BB',revision:null}]},path);
  assert.deepEqual((await searchEmbeddings({model,vector:[1,0]},path)).identities.map(r=>r.identity_id),['AA']);
  const job=(await indexStatus(path)).jobs.find(j=>j.identity_id==='BB')!;
  await commitEmbeddings('BB',{token:job.token,revision:null,model,records:[]},path);
  assert.deepEqual((await searchEmbeddings({model,vector:[1,0]},path)).identities.map(r=>r.identity_id),['AA']);
  assert.deepEqual((await searchEmbeddings({model:{...model,version:'missing'},vector:[1,0]},path)).identities,[]);
  for(const vector of [[0,0],[1],[NaN,0]])assert.throws(()=>searchEmbeddings({model,vector},path),{status:400});
});
