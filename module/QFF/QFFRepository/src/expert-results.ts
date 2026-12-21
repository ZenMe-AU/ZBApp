/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { createHash } from 'node:crypto';
import { Field, Schema, Utf8 } from 'apache-arrow';
import { openDataset, datasetPath } from './repository.ts';

export class ResearchStorageError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
const object = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = 6000): v is string => typeof v === 'string' && !!v.trim() && v.length <= max;
const date = (v: unknown) => text(v, 100) && Number.isFinite(Date.parse(v));
export const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
const identity = (v: unknown) => typeof v === 'string' && /^[a-z0-9_-]{1,120}$/i.test(v);
const invalid = () => new ResearchStorageError(400, 'Provide a valid version 1 research snapshot.');
const keys = (v: Record<string, unknown>, allowed: string[]) => Object.keys(v).every(k => allowed.includes(k));

// Reject unknown fields: analytical findings may be stored, not whole source profiles or Buddy records.
export function validateSnapshot(value: unknown): asserts value is Record<string, any> {
  if (!object(value) || !keys(value, ['version', 'criteria', 'steps']) || value.version !== 1 || !text(value.criteria)
    || !Array.isArray(value.steps) || !value.steps.length) throw invalid();
  const requests = new Set<string>();
  for (const step of value.steps) {
    if (!object(step) || !keys(step, ['operation', 'criteria', 'question', 'completed_at', 'result']) || !['search', 'expand', 'narrow', 'ask'].includes(step.operation)
      || !text(step.criteria) || !date(step.completed_at) || (step.question !== undefined && !text(step.question))) throw invalid();
    const result = step.result;
    if (!object(result) || !keys(result, ['request_id', 'complete', 'total_identities', 'findings', 'metrics', 'warnings']) || !text(result.request_id, 200) || requests.has(result.request_id)
      || typeof result.complete !== 'boolean' || !Number.isSafeInteger(result.total_identities) || !Array.isArray(result.findings)
      || result.total_identities !== result.findings.length || result.complete !== result.findings.every((f: any) => f?.status !== 'error')) throw invalid();
    if (result.metrics !== undefined && (!object(result.metrics) || Object.values(result.metrics).some(n => typeof n !== 'number' || !Number.isFinite(n) || n < 0))) throw invalid();
    if (result.warnings !== undefined && (!Array.isArray(result.warnings) || !result.warnings.every((warning: unknown) => text(warning, 1000)))) throw invalid();
    requests.add(result.request_id);
    const ids = new Set<string>();
    for (const f of result.findings) {
      if (!object(f) || !keys(f, ['identity_id', 'display_name', 'origin', 'criteria', 'question', 'status', 'summary', 'evidence', 'unknowns', 'revision', 'input_revision', 'observed_at'])
        || !identity(f.identity_id) || ids.has(f.identity_id) || !text(f.display_name, 200) || !['matcher', 'idt'].includes(f.origin)
        || f.origin !== (['search', 'expand'].includes(step.operation) ? 'matcher' : 'idt')
        || !text(f.criteria) || f.criteria !== step.criteria || (f.question !== undefined && !text(f.question))
        || !['match', 'no_match', 'insufficient_info', 'error'].includes(f.status) || !text(f.summary) || !date(f.observed_at)
        || (f.revision !== undefined && !text(f.revision, 200)) || (f.input_revision !== undefined && !text(f.input_revision, 200))
        || !Array.isArray(f.unknowns) || !f.unknowns.every((s: unknown) => text(s, 500)) || !Array.isArray(f.evidence)) throw invalid();
      ids.add(f.identity_id);
      if (['match', 'no_match'].includes(f.status) && !f.evidence.length || f.status === 'insufficient_info' && !f.unknowns.length) throw invalid();
      for (const e of f.evidence) {
        if (!object(e) || !keys(e, ['source_id', 'quote', 'kind', 'source_identity_id', 'created_at']) || !text(e.source_id, 200) || !text(e.quote, 2000)
          || (e.kind !== undefined && !['identity', 'preference', 'observation', 'relation'].includes(e.kind))
          || (e.source_identity_id !== undefined && !identity(e.source_identity_id)) || (e.created_at !== undefined && !date(e.created_at))) throw invalid();
      }
    }
  }
  if (value.steps[0].operation !== 'search') throw invalid();
}
const schema = new Schema(['snapshot_id', 'definition_id', 'created_at', 'content_hash', 'payload_json'].map(name => new Field(name, new Utf8(), false)));
let writer: Promise<unknown> = Promise.resolve();
async function table(path: string) {
  const db = await openDataset(path);
  return db.createEmptyTable('expert_research_snapshots', schema, { existOk: true });
}
export interface StoredSnapshot { snapshot_id: string; definition_id: string; created_at: string; payload: Record<string, any> }
export async function readSnapshot(id: string, path = process.env.QFF_DATASET_PATH || datasetPath): Promise<StoredSnapshot> {
  if (!uuid(id)) throw invalid();
  const [row] = await (await table(path)).query().where(`snapshot_id = '${id}'`).limit(1).toArray();
  if (!row) throw new ResearchStorageError(404, 'Saved research results were not found.');
  const payload = JSON.parse(row.payload_json); validateSnapshot(payload);
  return { snapshot_id: row.snapshot_id, definition_id: row.definition_id, created_at: row.created_at, payload };
}
export function writeSnapshot(id: string, body: unknown, path = process.env.QFF_DATASET_PATH || datasetPath): Promise<StoredSnapshot> {
  if (!uuid(id) || !object(body) || !keys(body, ['definition_id', 'payload']) || !uuid(body.definition_id)) throw invalid();
  validateSnapshot(body.payload);
  const definitionId = body.definition_id, payloadJson = JSON.stringify(body.payload);
  const hash = createHash('sha256').update(JSON.stringify([definitionId, payloadJson])).digest('hex');
  // shortcut: one local repository writer; use a cross-process uniqueness mechanism before hosted writes.
  const task = writer.catch(() => {}).then(async () => {
    const store = await table(path);
    const [old] = await store.query().where(`snapshot_id = '${id}'`).limit(1).toArray();
    if (old) {
      if (old.content_hash !== hash || old.definition_id !== definitionId) throw new ResearchStorageError(409, 'This save ID already contains different results.');
      return { snapshot_id: id, definition_id: definitionId, created_at: old.created_at, payload: JSON.parse(old.payload_json) };
    }
    const createdAt = new Date().toISOString();
    await store.add([{ snapshot_id: id, definition_id: definitionId, created_at: createdAt, content_hash: hash, payload_json: payloadJson }]);
    return { snapshot_id: id, definition_id: definitionId, created_at: createdAt, payload: JSON.parse(payloadJson) };
  });
  writer = task; return task;
}
