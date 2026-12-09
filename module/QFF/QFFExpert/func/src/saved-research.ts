/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExpertError, record, text, type ResearchResult } from './contracts.ts';
import { jsonBody } from './http.ts';
export interface ResearchStep { operation: 'search' | 'expand' | 'narrow' | 'ask'; criteria: string; question?: string; completed_at: string; result: ResearchResult }
export interface ResearchSnapshot { version: 1; criteria: string; steps: ResearchStep[] }
export interface SavedRevision { snapshot_id: string; revision: number; criteria: string; created_at: string; execution_count: number; request_hash: string }
export interface Definition { version: 1; definition_id: string; name: string; created_at: string; updated_at: string; revision: number; revisions: SavedRevision[] }
export interface SaveRequest { definition_id: string; snapshot_id: string; expected_revision: number; name: string; payload: ResearchSnapshot }
export interface StoredSnapshot { snapshot_id: string; definition_id: string; created_at: string; payload: ResearchSnapshot }
export const definitionsPath = fileURLToPath(new URL('../.data/definitions/', import.meta.url));
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
export function parseSave(value: unknown): SaveRequest {
  if (!record(value) || !uuid(value.definition_id) || !uuid(value.snapshot_id) || !Number.isSafeInteger(value.expected_revision) || (value.expected_revision as number) < 0
    || !text(value.name, 120) || !record(value.payload) || value.payload.version !== 1 || !text(value.payload.criteria)
    || !Array.isArray(value.payload.steps) || !value.payload.steps.length) throw new ExpertError(400, 'Name this research and provide valid results to save.');
  return { definition_id: value.definition_id, snapshot_id: value.snapshot_id, expected_revision: value.expected_revision as number, name: value.name.trim(), payload: value.payload as unknown as ResearchSnapshot };
}
export type StorageCall = (method: 'GET' | 'PUT', id: string, body?: unknown) => Promise<StoredSnapshot>;
export function resultStorage(env = process.env, fetchFn: typeof fetch = fetch): StorageCall {
  return async (method, id, body) => {
    if (!uuid(id)) throw new ExpertError(400, 'Invalid saved research ID.');
    let base: URL;
    try { base = new URL(env.QFF_REPOSITORY_API_URL || 'http://127.0.0.1:7182'); } catch { throw new ExpertError(503, 'Configure QFF Repository in Expert.'); }
    if (!['http:', 'https:'].includes(base.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.username || base.password || base.search || base.hash) throw new ExpertError(503, 'The fixture QFF Repository URL must use loopback.');
    try {
      const response = await fetchFn(new URL(`/api/v1/expert/snapshots/${id}`, base), { method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30000),
        headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (!response.ok) {
        await response.body?.cancel();
        throw new ExpertError([400, 404, 409, 413].includes(response.status) ? response.status : 502,
          response.status === 409 ? 'This save conflicts with existing results. Reopen the saved research before continuing.' : response.status === 404 ? 'Saved results were not found in QFF Repository.' : response.status === 400 || response.status === 413 ? 'These results cannot be saved: invalid data or size limit exceeded.' : 'QFF Repository could not save or load results. Your current work has been kept.');
      }
      const data = await jsonBody(response.body, 9 * 1024 * 1024);
      if (!record(data) || data.snapshot_id !== id || !uuid(data.definition_id) || !text(data.created_at, 100) || !record(data.payload)
        || data.payload.version !== 1 || !text(data.payload.criteria) || !Array.isArray(data.payload.steps)) throw new ExpertError(502, 'QFF Repository returned invalid saved research.');
      return data as unknown as StoredSnapshot;
    } catch (error) {
      if (error instanceof ExpertError) throw error;
      throw new ExpertError(502, 'QFF Repository could not be reached. Your current work has been kept; retry saving.');
    }
  };
}
async function definition(folder: string, id: string): Promise<Definition | undefined> {
  if (!uuid(id)) throw new ExpertError(400, 'Invalid research ID.');
  const file = join(folder, `${id}.json`);
  try {
    const stat = await lstat(file);
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) throw new Error('Invalid definition file');
    const data = JSON.parse(await readFile(file, 'utf8'));
    if (data.version !== 1 || data.definition_id !== id || !text(data.name, 120) || !Array.isArray(data.revisions) || !data.revisions.length || data.revision !== data.revisions.length
      || data.revisions.some((r: SavedRevision, i: number) => !uuid(r.snapshot_id) || r.revision !== i + 1 || !text(r.criteria) || !text(r.request_hash, 64) || !Number.isFinite(Date.parse(r.created_at)))) throw new Error('Invalid definition');
    return data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new ExpertError(500, 'A saved research definition could not be read. No data was overwritten.');
  }
}
export async function listResearch(folder = process.env.QFF_EXPERT_DEFINITIONS_ROOT || definitionsPath) {
  let files: string[];
  try { files = await readdir(folder); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
  const definitions: Definition[] = [];
  for (const file of files) if (file.endsWith('.json') && uuid(file.slice(0, -5))) { const saved = await definition(folder, file.slice(0, -5)); if (saved) definitions.push(saved); }
  return definitions.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}
let writer: Promise<unknown> = Promise.resolve();
export function saveResearch(request: SaveRequest, call: StorageCall, folder = process.env.QFF_EXPERT_DEFINITIONS_ROOT || definitionsPath): Promise<Definition> {
  const hash = createHash('sha256').update(JSON.stringify({ name: request.name, payload: request.payload })).digest('hex');
  const task = writer.catch(() => {}).then(async () => {
    const old = await definition(folder, request.definition_id);
    const duplicate = old?.revisions.find(r => r.snapshot_id === request.snapshot_id);
    if (duplicate) {
      if (duplicate.request_hash !== hash) throw new ExpertError(409, 'This save ID was already used for different research.');
      return old!;
    }
    if ((old?.revision || 0) !== request.expected_revision) throw new ExpertError(409, 'This research changed in another session. Reopen its latest version before saving.');
    // Persist results first, then atomically publish their reference. A retry repairs an interrupted publish.
    const stored = await call('PUT', request.snapshot_id, { definition_id: request.definition_id, payload: request.payload });
    if (stored.definition_id !== request.definition_id) throw new ExpertError(502, 'The saved results belong to a different research definition.');
    const now = new Date().toISOString(), revision = (old?.revision || 0) + 1;
    const next: Definition = { version: 1, definition_id: request.definition_id, name: request.name, created_at: old?.created_at || now, updated_at: now, revision,
      revisions: [...(old?.revisions || []), { snapshot_id: request.snapshot_id, revision, criteria: request.payload.criteria, created_at: stored.created_at, execution_count: request.payload.steps.length, request_hash: hash }] };
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const temporary = join(folder, `.${request.definition_id}.${randomUUID()}.tmp`);
    try { await writeFile(temporary, JSON.stringify(next, null, 2) + '\n', { mode: 0o600, flag: 'wx' }); await rename(temporary, join(folder, `${request.definition_id}.json`)); }
    finally { await rm(temporary, { force: true }); }
    return next;
  });
  writer = task; return task;
}
export async function openResearch(id: string, snapshotId: string | undefined, call: StorageCall, folder = process.env.QFF_EXPERT_DEFINITIONS_ROOT || definitionsPath) {
  const saved = await definition(folder, id);
  if (!saved) throw new ExpertError(404, 'Saved research was not found.');
  const revision = snapshotId ? saved.revisions.find(r => r.snapshot_id === snapshotId) : saved.revisions.at(-1);
  if (!revision) throw new ExpertError(404, 'This saved version does not belong to the research.');
  const snapshot = await call('GET', revision.snapshot_id);
  if (snapshot.definition_id !== id || snapshot.payload.criteria !== revision.criteria || snapshot.payload.steps.length !== revision.execution_count) throw new ExpertError(502, 'The saved results do not match this research definition.');
  return { definition: saved, opened_revision: revision.revision, snapshot };
}
