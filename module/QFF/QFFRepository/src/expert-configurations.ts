import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Bool, Field, Int32, Schema, Utf8 } from 'apache-arrow';
import { openDataset, datasetPath } from './repository.ts';
import { ResearchStorageError, uuid } from './expert-results.ts';

export interface ExpertConfiguration {
  version: 1; expert_id: string; name: string; definition: string;
  expert_type?: string; match_threshold: number; revision: number; created_at: string; updated_at: string;
}
const configFields = [
  new Field('version', new Int32(), true),
  ...['name', 'definition', 'expert_type', 'created_at', 'updated_at'].map(name => new Field(name, new Utf8(), true)),
  new Field('match_threshold', new Int32(), true),
];
const emptyConfig = Object.fromEntries(configFields.map(field => [field.name, null]));
const schema = new Schema([
  new Field('expert_id', new Utf8(), false), new Field('revision', new Int32(), false),
  new Field('deleted', new Bool(), false), ...configFields,
]);
const defaultPath = () => process.env.QFF_DATASET_PATH || datasetPath;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number): v is string => typeof v === 'string' && !!v.trim() && v.length <= max;
const revision = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 2147483647;
function id(value: unknown): asserts value is string { if (!uuid(value)) throw new ResearchStorageError(400, 'Invalid Expert ID.'); }
function fields(value: unknown): asserts value is Record<string, unknown> & { expert_id: string; name: string; definition: string; expert_type?: string; match_threshold?: number } {
  if (!object(value) || !text(value.name, 120) || !text(value.definition, 6000)
    || (value.expert_type !== undefined && !text(value.expert_type, 120))
    || (value.match_threshold !== undefined && (!Number.isInteger(value.match_threshold) || (value.match_threshold as number) < 0 || (value.match_threshold as number) > 100))) {
    throw new ResearchStorageError(400, 'Provide an Expert name, matching criteria and a match percentage from 0 to 100.');
  }
  id(value.expert_id);
}
function configuration(row: Record<string, unknown>): ExpertConfiguration {
  const { deleted, ...config } = row;
  if (config.expert_type === null) delete config.expert_type;
  return config as unknown as ExpertConfiguration;
}
async function openExpertTable(path: string) {
  const db = await openDataset(path);
  const store = (await db.tableNames()).includes('expert_configurations')
    ? await db.openTable('expert_configurations')
    : await db.createEmptyTable('expert_configurations', schema);
  const names = new Set((await store.schema()).fields.map(field => field.name));
  const hasPayload = names.has('payload_json');
  if (!hasPayload && !names.has('purpose')) return store;
  const rows = hasPayload ? await store.query().toArray() : [];
  // Validate all legacy rows before changing storage; keep the payload until migration succeeds.
  const migrated = rows.map(row => {
    let config: Record<string, unknown> = emptyConfig;
    if (!row.deleted) {
      const parsed = JSON.parse(row.payload_json);
      fields(parsed);
      if (parsed.expert_id !== row.expert_id || parsed.revision !== row.revision || parsed.version !== 1 || parsed.match_threshold === undefined
        || !revision(parsed.revision) || ![parsed.created_at, parsed.updated_at].every(value => typeof value === 'string' && Number.isFinite(Date.parse(value)))) {
        throw new Error('Invalid stored Expert configuration; migration stopped.');
      }
      config = Object.fromEntries(configFields.map(({ name }) => [name, parsed[name] ?? null]));
    }
    return { ...config, expert_id: row.expert_id, revision: row.revision, deleted: row.deleted, payload_json: row.payload_json };
  });
  // An earlier column migration may have left both purpose and payload_json.
  if (names.has('purpose')) await store.dropColumns(['purpose']);
  if (!hasPayload) return store;
  const missing = configFields.filter(field => !names.has(field.name));
  if (missing.length) await store.addColumns(missing.map(field => ({ name: field.name, valueSql: `CAST(NULL AS ${field.type instanceof Int32 ? 'INT' : 'STRING'})` })));
  if (migrated.length) await store.mergeInsert('expert_id').whenMatchedUpdateAll().execute(migrated);
  await store.dropColumns(['payload_json']);
  return store;
}
const openings = new Map<string, ReturnType<typeof openExpertTable>>();
async function table(path: string) {
  const key = resolve(path);
  let pending = openings.get(key);
  if (!pending) { pending = openExpertTable(key); openings.set(key, pending); }
  try { return await pending; }
  finally { if (openings.get(key) === pending) openings.delete(key); }
}
async function row(id: string, path: string) { return (await (await table(path)).query().where(`expert_id = '${id}'`).limit(1).toArray())[0]; }
// Like the existing snapshot writer, fixture writes are serialized in this process.
// shortcut: use a dedicated writer before enabling multiple hosted write instances.
let writer: Promise<unknown> = Promise.resolve();
function write<T>(action: () => Promise<T>): Promise<T> { const task = writer.catch(() => {}).then(action); writer = task; return task; }
async function put(config: ExpertConfiguration, path: string) {
  await (await table(path)).mergeInsert('expert_id').whenMatchedUpdateAll().whenNotMatchedInsertAll().execute([
    { ...emptyConfig, ...config, deleted: false },
  ]);
}
export async function listExperts(path = defaultPath()): Promise<ExpertConfiguration[]> {
  const rows = await (await table(path)).query().where('deleted = false').toArray();
  return rows.map(configuration).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}
export async function readExpert(expertId: string, path = defaultPath()): Promise<ExpertConfiguration> {
  id(expertId); const existing = await row(expertId, path);
  if (!existing || existing.deleted) throw new ResearchStorageError(404, 'Expert configuration not found.');
  return configuration(existing);
}
export async function saveExpert(input: unknown, path = defaultPath()): Promise<ExpertConfiguration> {
  fields(input);
  if (!revision(input.expected_revision)) throw new ResearchStorageError(400, 'Provide the expected Expert revision.');
  const expected = input.expected_revision;
  return write(async () => {
    const existing = await row(input.expert_id, path);
    if (existing?.deleted) throw new ResearchStorageError(409, 'This Expert was deleted. Reset to create a new Expert.');
    const old: ExpertConfiguration | undefined = existing ? configuration(existing) : undefined;
    const data = { name: input.name.trim(), definition: input.definition.trim(), expert_type: input.expert_type?.trim() ?? old?.expert_type, match_threshold: input.match_threshold ?? old?.match_threshold ?? 80 };
    if (old && Object.entries(data).every(([key, value]) => old[key as keyof ExpertConfiguration] === value)) return old;
    if ((old?.revision ?? 0) !== expected) throw new ResearchStorageError(409, 'This Expert changed in another session. Reload it before saving.');
    const now = new Date().toISOString();
    const next: ExpertConfiguration = { version: 1, expert_id: input.expert_id, ...data, revision: expected + 1, created_at: old?.created_at ?? now, updated_at: now };
    if (next.expert_type === undefined) delete next.expert_type;
    await put(next, path); return next;
  });
}
export async function deleteExpert(expertId: string, expected: unknown, path = defaultPath()) {
  id(expertId); if (!revision(expected) || expected < 1) throw new ResearchStorageError(400, 'Provide the expected Expert revision.');
  return write(async () => {
    const existing = await row(expertId, path);
    if (!existing) throw new ResearchStorageError(404, 'Expert configuration not found.');
    if (existing.deleted && existing.revision === expected + 1) return { deleted: true };
    if (existing.deleted || existing.revision !== expected) throw new ResearchStorageError(409, 'This Expert changed in another session. Reload it before deleting.');
    // Retain only an ID/revision tombstone so legacy imports cannot resurrect a deletion.
    await (await table(path)).update({ where: `expert_id = '${expertId}'`, values: { ...emptyConfig, deleted: true, revision: expected + 1 } });
    return { deleted: true };
  });
}
export async function importExpert(input: unknown, path = defaultPath()) {
  fields(input);
  if (input.version !== 1 || !revision(input.revision) || input.revision < 1 || typeof input.created_at !== 'string' || !Number.isFinite(Date.parse(input.created_at)) || typeof input.updated_at !== 'string' || !Number.isFinite(Date.parse(input.updated_at))) throw new ResearchStorageError(400, 'Invalid legacy Expert configuration.');
  const config: ExpertConfiguration = { version: 1, expert_id: input.expert_id, name: input.name, definition: input.definition, ...(input.expert_type === undefined ? {} : { expert_type: input.expert_type }), match_threshold: input.match_threshold ?? 80, revision: input.revision, created_at: input.created_at, updated_at: input.updated_at };
  return write(async () => {
    if (await row(config.expert_id, path)) return { imported: false };
    await put(config, path); return { imported: true };
  });
}

// Reuse the import path so local edits and deletion tombstones always win.
export async function seedDemoExperts(path = defaultPath()) {
  const records: unknown[] = JSON.parse(await readFile(new URL('../demo-experts.json', import.meta.url), 'utf8'));
  for (const record of records) await importExpert(record, path);
}
