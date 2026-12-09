// Opt-in live-provider regression check. Synthetic facts only; no repository writes.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { matchConditions } from './src/conditions.ts';
import { matchingProvider } from './src/provider.ts';
let local = {};
try { local = JSON.parse(await readFile(new URL('./local.settings.json', import.meta.url), 'utf8')).Values; }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const provider = matchingProvider({ ...local, ...process.env }), plans = new Map();
const criteria = 'Find identities with at least an 80% match. I am a real estate agent serving Brisbane CBD. Candidates must be students who want to purchase a property in Brisbane CBD and have a limited deposit. Preferably, their parents are interested in investing.';
const facts = {
  YES: 'I am currently a student. I want to purchase a property in Brisbane CBD. I have a limited deposit. My parents are interested in investing in property.',
  PARTIAL: 'I am currently a student. I want to purchase a property in Brisbane CBD. I have a limited deposit.',
  FAIL: 'I am not a student. I want to purchase a property in Brisbane CBD. I have a limited deposit. My parents are interested in investing.',
  KEYWORD: 'I live in Brisbane. I am a graphic designer.',
  AWAY: 'I live in Melbourne. I am currently a student. I want to purchase a property in Brisbane CBD. I have a limited deposit.',
};
const snapshot = () => ({ candidates: Object.entries(facts).map(([identity_id, text]) => ({ identity_id, display_name: identity_id, profile_revision: 'synthetic', sources: [{ source_id: 'identity:detail:1', kind: 'identity', text }] })), errors: [], total_identities: 5 });
const ids = rows => rows.map(r => r.identity_id).sort();
async function check(name, definition, expected) {
  let calls = 0; const start = performance.now();
  const result = await matchConditions(snapshot(), definition, { complete(system, input) { calls++; return provider.complete(system, input); } }, undefined, plans);
  console.log(JSON.stringify({ check: name, ms: Math.round(performance.now() - start), calls, cached_plan: result.metrics.plan_cache_hit, matches: ids(result.matches), excluded: ids(result.non_matches), unknown: ids(result.insufficient_info), errors: result.errors }));
  assert.equal(calls, 1); assert.equal(result.complete, true);
  assert.deepEqual(ids(result.matches), expected.matches);
  assert.deepEqual(ids(result.non_matches), expected.excluded);
  assert.deepEqual(ids(result.insufficient_info), expected.unknown);
  return result;
}
const first = await check('required vs optional, occupation vs student, purchase vs residence', criteria, { matches: ['AWAY','PARTIAL','YES'], excluded: ['FAIL'], unknown: ['KEYWORD'] });
assert.equal(first.metrics.plan_cache_hit, 0);
// Reuse interpretation but change the person's actual evidence. Stale matches must disappear.
facts.YES = 'I am not a student. I do not want to buy a property. I have a limited deposit.';
const fresh = await check('same definition with changed facts', criteria, { matches: ['AWAY','PARTIAL'], excluded: ['FAIL','YES'], unknown: ['KEYWORD'] });
assert.equal(fresh.metrics.plan_cache_hit, 1); assert.deepEqual(fresh.plan, first.plan);
// Two alternative audiences, with a universal purchase-location requirement.
facts.YES = 'I am a parent, not a student. I want to invest in a property in Brisbane CBD.';
facts.FAIL = 'I am a parent, not a student. I do not want to buy or invest in Brisbane CBD.';
await check('OR audiences with shared location intent', 'Find students wanting to buy property in Brisbane CBD OR parents wanting to invest in property in Brisbane CBD. Living in Brisbane is not required. 80% match.', { matches: ['AWAY','PARTIAL','YES'], excluded: ['FAIL'], unknown: ['KEYWORD'] });
console.log('PASS: live model, explicit unknowns, required/optional, ownership, OR, residence versus intent, one call, reused plan with fresh facts.');
