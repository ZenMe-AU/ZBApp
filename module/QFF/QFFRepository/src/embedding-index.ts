import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Field, FixedSizeList, Float32, Schema, Utf8 } from 'apache-arrow';
import { openDataset, datasetPath } from './repository.ts';
import { ResearchStorageError, uuid } from './expert-results.ts';
const root = () => process.env.QFF_DATASET_PATH || datasetPath;
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const object = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const identity = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9_-]{1,120}$/i.test(v);
const digest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const invalid = () => new ResearchStorageError(400, 'Invalid embedding index request.');
export interface Model { name: string; version: string; dimensions: number }
interface Active { table: string; generation: string; revision: string; model: Model; count: number }
export interface Job { identity_id: string; revision: string | null; token: string; status: 'pending' | 'failed' | 'complete'; active?: Active; error?: string }
interface State { version: 1; jobs: Job[]; streams: { id: string; sequence: number; batch_id: string; hash: string }[] }
async function state(path: string): Promise<State> {
  try {
    const v = JSON.parse(await readFile(join(path, '.embedding-jobs.json'), 'utf8'));
    if (v.version !== 1 || !Array.isArray(v.jobs) || !Array.isArray(v.streams)) throw new Error('Invalid index state');
    return v;
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; return { version: 1, jobs: [], streams: [] }; }
}
async function publish(path: string, value: State) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const temporary = join(path, `.${randomUUID()}.tmp`);
  try { await writeFile(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx' }); await rename(temporary, join(path, '.embedding-jobs.json')); }
  finally { await rm(temporary, { force: true }); }
}
// shortcut: one local repository process serializes writes; hosted deployment needs distributed coordination.
let writer: Promise<unknown> = Promise.resolve();
function write<T>(action: () => Promise<T>): Promise<T> { const task = writer.catch(() => {}).then(action); writer = task; return task; }
export function acceptChanges(body: unknown, path = root()) {
  if (!object(body) || !uuid(body.batch_id) || !uuid(body.stream_id) || !Number.isSafeInteger(body.sequence) || body.sequence < 1 || !Array.isArray(body.changes) || body.changes.length > 10000) throw invalid();
  const seen = new Set<string>();
  for (const c of body.changes) {
    if (!object(c) || !identity(c.identity_id) || seen.has(c.identity_id) || (c.revision !== null && !digest(c.revision))) throw invalid();
    seen.add(c.identity_id);
  }
  return write(async () => {
    const data = await state(path), old = data.streams.find(s => s.id === body.stream_id), contentHash = hash(body);
    if (old && body.sequence === old.sequence && body.batch_id === old.batch_id && contentHash === old.hash) return { batch_id: body.batch_id, duplicate: true };
    if (body.sequence !== (old?.sequence || 0) + 1) throw new ResearchStorageError(409, 'Change batch is out of sequence. Retain and reconcile the sender checkpoint.');
    for (const change of body.changes) {
      const i = data.jobs.findIndex(j => j.identity_id === change.identity_id), previous = data.jobs[i];
      const job: Job = { identity_id: change.identity_id, revision: change.revision, token: randomUUID(), status: 'pending', ...(previous?.active ? { active: previous.active } : {}) };
      if (i < 0) data.jobs.push(job); else data.jobs[i] = job;
    }
    const next = { id: body.stream_id, sequence: body.sequence, batch_id: body.batch_id, hash: contentHash };
    if (old) Object.assign(old, next); else data.streams.push(next);
    await publish(path, data);
    return { batch_id: body.batch_id, duplicate: false };
  });
}
export async function indexStatus(path = root()) {
  const data = await state(path);
  return { initialized: data.streams.length > 0, stale: !data.streams.length || data.jobs.some(j => j.status !== 'complete'), jobs: data.jobs };
}
export function readEmbeddings(id: string, path = root()) {
  if (!identity(id)) throw invalid();
  return write(async () => {
  const job = (await state(path)).jobs.find(j => j.identity_id === id);
  if (!job?.active) return { identity_id: id, stale: job?.status !== 'complete', model: null, records: [] };
  const active = job.active;
  const table = await (await openDataset(path)).openTable(active.table);
  const rows = await table.query().where(`identity_id = '${id}' AND generation = '${active.generation}'`).toArray();
  return { identity_id: id, revision: active.revision, stale: job.status !== 'complete', model: active.model,
    records: rows.map(row => ({ source_id: row.source_id, source_type: row.source_type, source_revision: row.source_revision, input_hash: row.input_hash, vector: Array.from(row.vector as Iterable<number>) })) };
  });
}
function validateModel(v: unknown): asserts v is Model {
  if (!object(v) || !['name', 'version'].every(k => typeof v[k] === 'string' && v[k].trim() && v[k].length <= 200) || !Number.isInteger(v.dimensions) || v.dimensions < 1 || v.dimensions > 4096) throw invalid();
}
// Rank all published sources, then group by their owning identity. No similarity threshold decides a match.
export function searchEmbeddings(body: unknown, path = root()) {
  if (!object(body)) throw invalid();
  if (body.source_type !== undefined && !['identity', 'preference'].includes(body.source_type)) throw invalid();
  validateModel(body.model);
  if (!Array.isArray(body.vector) || body.vector.length !== body.model.dimensions
    || !body.vector.every((v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e10)
    || !body.vector.some((v: number) => v !== 0)) throw invalid();
  const model: Model = { name: body.model.name, version: body.model.version, dimensions: body.model.dimensions };
  return write(async () => {
    const data = await state(path);
    const jobs = data.jobs.filter(j => j.status === 'complete' && j.active && hash(j.active.model) === hash(model));
    const count = jobs.reduce((sum, j) => sum + j.active!.count, 0);
    if (!count) return { identities: [] };
    const table = await (await openDataset(path)).openTable(`identity_embeddings_${hash(model).slice(0, 24)}`);
    const generations = jobs.map(j => `(identity_id = '${j.identity_id}' AND generation = '${j.active!.generation}')`).join(' OR ');
    const filter = `(${generations})${body.source_type ? ` AND source_type = '${body.source_type}'` : ''}`;
    // Exact search over current generations avoids orphan rows and approximate-index recall loss in fixture mode.
    const rows = await table.vectorSearch(body.vector).distanceType('cosine').bypassVectorIndex()
      .where(filter).limit(count).select(['identity_id', 'source_id', '_distance']).toArray();
    const identities = new Map<string, { identity_id: string; distance: number; source_ids: string[] }>();
    for (const row of rows) {
      if (!Number.isFinite(row._distance)) continue;
      let item = identities.get(row.identity_id);
      if (!item) { item = { identity_id: row.identity_id, distance: row._distance, source_ids: [] }; identities.set(row.identity_id, item); }
      item.source_ids.push(row.source_id);
    }
    return { identities: [...identities.values()] };
  });
}
export function commitEmbeddings(id: string, body: unknown, path = root()) {
  if (!identity(id) || !object(body) || !uuid(body.token) || (body.revision !== null && !digest(body.revision)) || !Array.isArray(body.records)) throw invalid();
  validateModel(body.model);
  if (body.revision === null && body.records.length) throw invalid();
  const seen = new Set<string>();
  for (const r of body.records) {
    if (!object(r) || typeof r.source_id !== 'string' || !/^(identity|preference):[a-z0-9:_-]{1,150}$/i.test(r.source_id) || seen.has(r.source_id)
      || !['identity', 'preference'].includes(r.source_type) || !r.source_id.startsWith(`${r.source_type}:`) || !digest(r.source_revision) || !digest(r.input_hash)
      || !Array.isArray(r.vector) || r.vector.length !== body.model.dimensions || !r.vector.every((v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e10)) throw invalid();
    seen.add(r.source_id);
  }
  return write(async () => {
    const data = await state(path), job = data.jobs.find(j => j.identity_id === id);
    if (!job || job.token !== body.token || job.revision !== body.revision) throw new ResearchStorageError(409, 'A newer source change superseded this refresh.');
    if (job.status === 'complete') return { committed: true, duplicate: true };
    const db = await openDataset(path), previous = job.active;
    const model: Model = { name: body.model.name, version: body.model.version, dimensions: body.model.dimensions };
    if (body.revision !== null) {
      const tableName = `identity_embeddings_${hash(model).slice(0, 24)}`;
      const schema = new Schema([...['identity_id', 'source_id', 'source_type', 'source_revision', 'input_hash', 'generation'].map(k => new Field(k, new Utf8(), false)), new Field('vector', new FixedSizeList(model.dimensions, new Field('item', new Float32(), false)), false)]);
      const table = (await db.tableNames()).includes(tableName)
        ? await db.openTable(tableName) : await db.createEmptyTable(tableName, schema);
      // Remove an unpublished generation left by an interrupted commit, then retry it.
      await table.delete(`identity_id = '${id}' AND generation = '${job.token}'`);
      if (body.records.length) await table.add(body.records.map((r: any) => ({ identity_id: id, source_id: r.source_id, source_type: r.source_type, source_revision: r.source_revision, input_hash: r.input_hash, generation: job.token, vector: r.vector })));
      job.active = { table: tableName, generation: job.token, revision: body.revision, model, count: body.records.length };
    } else delete job.active;
    job.status = 'complete'; delete job.error;
    await publish(path, data);
    // Visibility is controlled by the published pointer; cleanup failure cannot reactivate old vectors.
    if (previous && previous.generation !== job.active?.generation) {
      await (await db.openTable(previous.table)).delete(`identity_id = '${id}' AND generation = '${previous.generation}'`).catch(() => {});
    }
    return { committed: true, duplicate: false };
  });
}
export function failRefresh(id: string, body: unknown, path = root()) {
  const messages: Record<string, string> = { provider_auth: 'Embedding access was denied or credentials are unavailable. Configure the derivation service key or Azure permissions.', provider_limit: 'Embedding provider rate or quota limit reached. Pending work will retry.', provider: 'Embedding provider failed or is not configured; the worker will retry.', source: 'Source could not be read consistently; the worker will retry.', storage: 'Embedding storage failed; the worker will retry.' };
  if (!identity(id) || !object(body) || !uuid(body.token) || !Object.hasOwn(messages, body.reason)) throw invalid();
  return write(async () => { const data = await state(path), job = data.jobs.find(j => j.identity_id === id);
    if (!job || job.token !== body.token) throw new ResearchStorageError(409, 'Refresh was superseded.');
    if (job.status !== 'complete') { job.status = 'failed'; job.error = messages[body.reason]; await publish(path, data); }
    return { recorded: true };
  });
}
