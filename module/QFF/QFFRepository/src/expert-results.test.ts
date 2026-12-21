import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readSnapshot, validateSnapshot, writeSnapshot } from './expert-results.ts';
import { openDataset } from './repository.ts';
const payload = () => ({ version: 1, criteria: 'Enjoys hiking', steps: [{ operation: 'search', criteria: 'Enjoys hiking', completed_at: '2026-12-08T00:00:00Z', result: {
  request_id: randomUUID(), complete: true, total_identities: 1, findings: [{ identity_id: 'AA', display_name: 'Synthetic Alex', origin: 'matcher', criteria: 'Enjoys hiking', status: 'match',
    summary: 'Enjoys hiking.', evidence: [{ source_id: 'preference:hiking', quote: 'Enjoys hiking.' }], unknowns: [], revision: 'r1', observed_at: '2026-12-08T00:00:00Z' }],
} }] });
test('Lance snapshots survive reopening, are immutable and deduplicate concurrent retries without touching canonical runs', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'expert-results-')); t.after(() => rm(folder, { recursive: true, force: true }));
  const id = randomUUID(), body = { definition_id: randomUUID(), payload: payload() };
  Object.assign(body.payload.steps[0].result, { metrics: { ai_calls: 1, total_ms: 100, prompt_tokens: 123, completion_tokens: 45, total_tokens: 168 },
    warnings: ['Semantic ranking was unavailable; every current candidate was evaluated in source order.'] });
  const [first, duplicate] = await Promise.all([writeSnapshot(id, body, folder), writeSnapshot(id, body, folder)]);
  assert.deepEqual(duplicate, first); assert.deepEqual(await readSnapshot(id, folder), first);
  assert.deepEqual(first.payload.steps[0].result.warnings, ['Semantic ranking was unavailable; every current candidate was evaluated in source order.']);
  const db = await openDataset(folder);
  assert.equal(await (await db.openTable('expert_research_snapshots')).countRows(), 1);
  assert.equal(await (await db.openTable('runs')).countRows(), 0);
  await assert.rejects(writeSnapshot(id, { ...body, payload: { ...body.payload, criteria: 'New criteria' } }, folder), { status: 409 });
  await assert.rejects(writeSnapshot(id, { ...body, definition_id: randomUUID() }, folder), { status: 409 });
  await assert.rejects(readSnapshot(randomUUID(), folder), { status: 404 });
});
test('storage rejects source dumps, malformed history, invalid evidence and unsafe IDs', async () => {
  for (const change of [
    (p: any) => { p.profile = { private: true }; },
    (p: any) => { p.steps[0].result.findings[0].buddy = {}; },
    (p: any) => { p.steps[0].result.findings[0].identity_id = '../AA'; },
    (p: any) => { p.steps[0].result.findings[0].evidence = []; },
    (p: any) => { p.steps[0].operation = 'ask'; },
    (p: any) => { p.steps.push(p.steps[0]); },
    (p: any) => { p.steps[0].result.total_identities = 2; },
    (p: any) => { p.steps[0].result.metrics = { total_tokens: -1 }; },
    (p: any) => { p.steps[0].result.metrics = { total_tokens: Infinity }; },
    (p: any) => { p.steps[0].result.metrics = { profile: { private: true } }; },
    (p: any) => { p.steps[0].result.metrics = []; },
    (p: any) => { p.steps[0].result.warnings = ['']; },
    (p: any) => { p.steps[0].result.warnings = ['x'.repeat(1001)]; },
    (p: any) => { p.steps[0].result.warnings = [{ private: true }]; },
  ]) { const p = payload(); change(p); assert.throws(() => validateSnapshot(p), { status: 400 }); }
  await assert.rejects(readSnapshot("x' OR 1=1"), { status: 400 });
});
