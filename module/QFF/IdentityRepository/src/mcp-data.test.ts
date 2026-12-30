import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readMcpSnapshot } from './mcp-data.ts';
import { readTwinSource } from './twin-source.ts';

test('structured projection reuses REST source policy without leaking internal fields or inventing missing data', async () => {
  const root = await mkdtemp(join(tmpdir(), 'repo-mcp-')), folder = join(root, 'DT'); await mkdir(folder);
  const write = (kind: string, data: unknown) => writeFile(join(folder, `DT-${kind}.json`), JSON.stringify(data));
  try {
    await write('identity', { identity_id: 'DT', name: 'Synthetic', age: 30, details: [{ label: 'Note', value: 'A saved detail' }], buddy_identity_updates: { secret: 'DO_NOT_EXPORT' } });
    await write('relations', { identity_id: 'DT', relations: [] });
    await write('properties', { identity_id: 'DT', preferences: [
      { preference_id: 'p1', keyword: 'Golf', definition: 'Dislikes screen golf.', kind: 'interest', personas: [{ persona: '', affinity: -0.5 }], buddy_approval: { proposal_id: 'internal', approved_at: '2026-01-01' } },
      { preference_id: 'p2', keyword: 'Try', definition: 'Wants to try hiking.', kind: 'want', personas: [] },
      { preference_id: 'p3', keyword: 'Old', definition: 'Old preference', kind: 'interest', personas: [], superseded_by: 'p1' },
    ] });
    const before = await readFile(join(folder, 'DT-properties.json'), 'utf8');
    const data = await readMcpSnapshot('DT', false, root), rest = await readTwinSource(folder, 'DT');
    assert.equal(data.preferences.length, 2); assert.equal(data.preferences[0].personas[0].affinity, -0.5);
    assert.deepEqual(data.preferences[1].personas, []); assert.equal('want_type' in data.preferences[1], false);
    assert.equal(JSON.stringify(data).includes('buddy_approval'), false); assert.equal(JSON.stringify(data).includes('DO_NOT_EXPORT'), false);
    assert.deepEqual(data.profile.map(p => p.field), ['name']); assert.deepEqual(data.observations, []);
    for (const p of data.preferences) assert.equal(p.evidence_text, rest.sources.find(s => s.id === p.source_id)?.text);
    const full = await readMcpSnapshot('DT', true, root);
    assert.equal(full.profile.find(p => p.field === 'age')?.value, 30);
    assert.equal(full.profile.find(p => p.field === 'details')?.label, 'Note');
    const research = await readMcpSnapshot('DT', 'research', root);
    assert.deepEqual(research.preferences.map(p => p.preference_id), ['p1']); // No guessed wish/goal for p2.
    await write('input', { version: 1, identity_id: 'DT', inputs: [
      { input_id: '11111111-1111-4111-8111-111111111111', identity_id: 'DT', source_identity_id: 'SHOP', source_type: 'service', input_type: 'enquiry', content: 'Asked about prices.', created_at: '2026-12-01T00:00:00Z', status: 'received', confidence: 0 },
      { input_id: '22222222-2222-4222-8222-222222222222', identity_id: 'DT', source_identity_id: 'SHOP', source_type: 'service', input_type: 'enquiry', content: 'Rejected report', created_at: '2026-12-01T00:00:00Z', status: 'rejected' },
    ] });
    const withObservation = await readMcpSnapshot('DT', false, root);
    assert.equal(withObservation.observations.length, 1); assert.equal(withObservation.observations[0].confidence, 0);
    assert.equal((await readMcpSnapshot('DT', 'research', root)).observations.length, 0);
    assert.equal(await readFile(join(folder, 'DT-properties.json'), 'utf8'), before);
  } finally { await rm(root, { recursive: true, force: true }); }
});
