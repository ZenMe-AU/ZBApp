import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveAgent, openAgent, listAgents } from './agents.ts';
import { search } from './research.ts';
test('Expert definitions persist independently of Research with conflict detection and retry safety', async t => {
  const root = await mkdtemp(join(tmpdir(), 'qff-expert-agent-')); t.after(() => rm(root, { recursive: true, force: true }));
  const input = { expert_id: randomUUID(), expected_revision: 0, name: 'Synthetic buyer expert', expert_type: 'Property', definition: 'Find students who want to purchase property. At least an 80% match.' };
  const first = await saveAgent(input, root); assert.equal(first.revision, 1);
  assert.deepEqual(await saveAgent(input, root), first);
  assert.equal((await listAgents(root)).length, 1); assert.deepEqual(await openAgent(input.expert_id, root), first);
  assert.equal(JSON.parse(await readFile(join(root, `${input.expert_id}.json`), 'utf8')).definition, input.definition);
  await assert.rejects(saveAgent({ ...input, definition: 'Different' }, root), { status: 409 });
  const next = await saveAgent({ ...input, expected_revision: 1, definition: 'Find students interested in science.' }, root); assert.equal(next.revision, 2);
  await assert.rejects(openAgent('../escape', root), { status: 400 });
  let calls = 0;
  await search({ criteria: next.definition, evaluation_mode: 'conditions', record_missing_info: true }, async (service, path, body) => {
    calls++; assert.equal(service, 'Matcher'); assert.equal(path, '/api/v1/matches'); assert.deepEqual(body, { criteria: next.definition, evaluation_mode: 'conditions', record_missing_info: true });
    return { request_id: 'synthetic', criteria: next.definition, created_at: new Date().toISOString(), total_identities: 0, evaluated_identities: 0, complete: true, matches: [], non_matches: [], insufficient_info: [], errors: [] };
  });
  assert.equal(calls, 1);
});

test('Agent name, purpose and criteria persist without a type; old configurations remain readable', async t => {
  const root = await mkdtemp(join(tmpdir(), 'qff-agent-purpose-')); t.after(() => rm(root, { recursive: true, force: true }));
  const input = { expert_id: randomUUID(), expected_revision: 0, name: 'Housing', purpose: 'Help students find a first home', definition: 'Wants to buy an apartment in Brisbane CBD.' };
  const first = await saveAgent(input, root);
  assert.equal(first.expert_type, undefined);
  assert.deepEqual(await openAgent(input.expert_id, root), first);
  assert.deepEqual(await saveAgent(input, root), first);
  const next = await saveAgent({ ...input, expected_revision: 1, purpose: 'Help first-home buyers' }, root);
  assert.equal(next.revision, 2); assert.equal(next.definition, first.definition);
  assert.equal(next.purpose, 'Help first-home buyers');
  await assert.rejects(saveAgent({ ...input, purpose: 'x'.repeat(1001) }, root), { status: 400 });
  await assert.rejects(saveAgent({ ...input, definition: 'x'.repeat(6000) }, root), { status: 400 });
  const old = await saveAgent({ ...input, expert_id: randomUUID(), expert_type: 'Property' }, root);
  const edited = await saveAgent({ expert_id: old.expert_id, expected_revision: 1, name: 'Renamed', definition: old.definition }, root);
  assert.equal(edited.expert_type, 'Property'); assert.equal(edited.purpose, old.purpose);
});
