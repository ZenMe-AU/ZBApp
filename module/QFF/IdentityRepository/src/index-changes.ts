import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchingPreference, fixtureRoot, profileIds, RequestError, resolveProfileFolder, verifyIdentityOwner } from './repository.ts';

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const record = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
export interface IndexSource { source_id: string; source_type: 'identity' | 'preference'; text: string; input_hash: string; source_revision: string }
export async function indexSource(id: string, root = fixtureRoot) {
  const folder = await resolveProfileFolder(id, root);
  await verifyIdentityOwner(folder, id);
  const read = async (kind: string) => {
    const file = join(folder, `${id}-${kind}.json`);
    const stat = await lstat(file);
    if (!stat.isFile() || stat.size > 5 * 1024 * 1024) throw new RequestError(422, 'Index source is invalid or too large.');
    const data = JSON.parse(await readFile(file, 'utf8'));
    if (!record(data) || data.identity_id !== id) throw new RequestError(422, 'Index source identity does not match its owner.');
    return data;
  };
  const [identity, properties] = await Promise.all([read('identity'), read('properties')]);
  if (!Array.isArray(properties.preferences)) throw new RequestError(422, 'Index preferences are invalid.');
  const sources: IndexSource[] = [];
  const add = (source_id: string, source_type: IndexSource['source_type'], text: string, metadata: unknown) => {
    if (!text.trim() || text.length > 20000 || sources.some(s => s.source_id === source_id)) throw new RequestError(422, 'Index source text or ID is invalid.');
    sources.push({ source_id, source_type, text, input_hash: hash(text), source_revision: hash([text, metadata]) });
  };
  for (const key of ['name', 'summary', 'occupation', 'location', 'age', 'gender']) {
    const value = identity[key];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' && !(typeof value === 'number' && Number.isFinite(value))) throw new RequestError(422, 'Index profile field is invalid.');
    add(`identity:${key}`, 'identity', `${key}: ${value}`, null);
  }
  if (identity.details !== undefined && !Array.isArray(identity.details)) throw new RequestError(422, 'Index profile details are invalid.');
  for (const [i, detail] of (identity.details || []).entries()) {
    if (!record(detail) || typeof detail.label !== 'string' || typeof detail.value !== 'string') throw new RequestError(422, 'Index profile detail is invalid.');
    add(`identity:detail:${i}`, 'identity', `${detail.label}: ${detail.value}`, null);
  }
  for (const pref of properties.preferences) {
    if (!record(pref) || typeof pref.preference_id !== 'string' || !/^[a-z0-9_-]{1,120}$/i.test(pref.preference_id)) throw new RequestError(422, 'Index preference ID is invalid.');
    if (!matchingPreference(pref)) continue;
    if (typeof pref.keyword !== 'string' || typeof pref.definition !== 'string' || !pref.definition.trim()) throw new RequestError(422, 'Index preference text is invalid.');
    // Context and affinity affect freshness, but do not enter the primary semantic embedding.
    add(`preference:${pref.preference_id}`, 'preference', `${pref.keyword}: ${pref.definition}`, [pref.kind, pref.want_type, pref.personas]);
  }
  sources.sort((a, b) => a.source_id.localeCompare(b.source_id));
  return { identity_id: id, revision: hash(sources), sources };
}
export interface ChangeBatch { batch_id: string; stream_id: string; sequence: number; changes: { identity_id: string; revision: string | null }[] }
interface Checkpoint { version: 1; stream_id: string; sequence: number; acknowledged: [string, string][]; pending?: { batch: ChangeBatch; snapshot: [string, string][] }; last_sent_at?: string }
export const changesPath = process.env.QFF_INDEX_CHANGES_PATH || fileURLToPath(new URL('../.data/index-changes.json', import.meta.url));
async function write(file: string, data: unknown) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${randomUUID()}.tmp`;
  try { await writeFile(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600 }); await rename(temp, file); } finally { await rm(temp, { force: true }); }
}
let running = false;
export async function dispatchChanges(send: (batch: ChangeBatch) => Promise<void>, root = fixtureRoot, file = changesPath, force = false) {
  if (running) throw new RequestError(409, 'Index reconciliation is already running.');
  running = true;
  try {
    let state: Checkpoint;
    try { state = JSON.parse(await readFile(file, 'utf8')); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; state = { version: 1, stream_id: randomUUID(), sequence: 0, acknowledged: [] }; }
    if (state.version !== 1 || !Array.isArray(state.acknowledged) || !Number.isSafeInteger(state.sequence)) throw new Error('Invalid index checkpoint; restore it rather than overwriting.');
    if (!state.pending) {
      // A missing source root is an outage, not evidence that all identities were deleted.
      if (!(await lstat(root)).isDirectory()) throw new Error('Identity root is unavailable.');
      const current = new Map<string, string>();
      for (const id of await profileIds(root)) {
        try { current.set(id, (await indexSource(id, root)).revision); }
        catch { current.set(id, hash({ unavailable_index_source: id })); }
      }
      const previous = new Map(state.acknowledged);
      const changes: ChangeBatch['changes'] = [];
      for (const [identity_id, revision] of current) if (force || previous.get(identity_id) !== revision) changes.push({ identity_id, revision });
      for (const identity_id of previous.keys()) if (!current.has(identity_id)) changes.push({ identity_id, revision: null });
      if (!changes.length && state.sequence > 0) return { sent: 0 };
      state.pending = { batch: { batch_id: randomUUID(), stream_id: state.stream_id, sequence: state.sequence + 1, changes }, snapshot: [...current] };
      await write(file, state);
    }
    const pending = state.pending;
    await send(pending.batch);
    state.sequence = pending.batch.sequence; state.acknowledged = pending.snapshot; state.last_sent_at = new Date().toISOString(); delete state.pending;
    await write(file, state);
    return { sent: pending.batch.changes.length, batch_id: pending.batch.batch_id };
  } finally { running = false; }
}
export async function sendChangeBatch(batch: ChangeBatch) {
  const base = new URL(process.env.QFF_REPOSITORY_API_URL || 'http://127.0.0.1:7182');
  if (!['http:', 'https:'].includes(base.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.username || base.password || base.search || base.hash) throw new Error('Configure a loopback QFF Repository URL.');
  const response = await fetch(new URL('/api/v1/index/changes', base), { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch) });
  if (!response.ok) { await response.body?.cancel(); throw new Error(`Index change delivery failed (${response.status}); the batch remains pending.`); }
  const ack = await response.json() as { batch_id?: string };
  if (ack.batch_id !== batch.batch_id) throw new Error('Index change acknowledgement does not match the pending batch.');
}
