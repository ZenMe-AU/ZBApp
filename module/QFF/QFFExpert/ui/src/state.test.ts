import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Finding, FindingStatus } from '../../func/src/contracts.ts';
import { currentCandidates, updateRows } from './state.ts';
const f = (identity_id: string, status: FindingStatus, criteria = 'Hiking'): Finding => ({ identity_id, status, criteria, display_name: `Synthetic ${identity_id}`, origin: 'matcher', summary: criteria, evidence: [], unknowns: status === 'insufficient_info' ? ['Missing preference'] : [], observed_at: '2026-12-07T00:00:00Z' });
test('expansion deduplicates, preserves earlier matches and records each criterion separately', () => {
  const original = updateRows([], [f('AA', 'match'), f('BB', 'no_match')], 'search');
  const expanded = updateRows(original, [f('AA', 'no_match', 'Cars'), f('BB', 'match', 'Cars'), f('CC', 'insufficient_info', 'Cars')], 'expand');
  assert.equal(expanded.length, 3); assert.deepEqual(expanded.map(r => r.status), ['match', 'match', 'insufficient_info']);
  assert.equal(expanded[0].findings.length, 2); assert.equal(expanded[0].summary, 'Hiking'); assert.equal(original[0].findings.length, 1);
  const uncertainExpansion = updateRows(original, [f('BB', 'insufficient_info', 'Cars')], 'expand');
  assert.equal(uncertainExpansion[1].status, 'no_match', 'Expansion only reactivates an excluded identity when a new match is confirmed');
});
test('narrowing retains missing info and failed identities, keeps excluded records accessible, and enrichment never filters', () => {
  const original = updateRows([], [f('AA', 'match'), f('BB', 'match'), f('CC', 'match')], 'search');
  const narrowed = updateRows(original, [f('AA', 'no_match'), f('BB', 'insufficient_info'), f('CC', 'error')], 'narrow');
  assert.deepEqual(currentCandidates(narrowed).map(r => r.identity_id), ['BB', 'CC']);
  assert.equal(narrowed[2].status, 'match'); assert(narrowed[2].error); assert.equal(narrowed.length, 3);
  const again = updateRows(narrowed, [f('BB', 'match', 'Cars')], 'narrow');
  assert.equal(again[1].status, 'insufficient_info', 'Meeting a new criterion cannot prove an earlier missing preference');
  const enriched = updateRows(original, [f('AA', 'no_match')], 'ask'); assert.equal(enriched[0].status, 'match'); assert.equal(enriched[0].findings.length, 2);
  assert.deepEqual(updateRows(original, [f('ZZ', 'match')], 'search').map(r => r.identity_id), ['ZZ']);
});
