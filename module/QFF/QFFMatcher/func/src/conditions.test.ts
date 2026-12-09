import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessConditions, expandAssessment, matchConditions, parsePlan, scorePolicy, type ConditionPlan, type ConditionState } from './conditions.ts';
import { recordMatchingQuestions } from './missing-info.ts';
import { record, parseMatchingRequest, type MatchingCandidate } from './contracts.ts';
const candidate: MatchingCandidate = { identity_id: 'ST', display_name: 'Synthetic Student', profile_revision: 'r1', sources: [{ source_id: 'identity:detail:1', kind: 'identity', text: 'I am a student. I want to buy a Brisbane CBD property. I have a limited deposit. My parents want to invest.' }] };
const definition = 'Find students seeking a Brisbane CBD purchase with a limited deposit; preferably parents investment. 80% match';
const plan: ConditionPlan = { target: 'Students seeking property', interpretation: 'Requester is an agent; targets are buyers, not agents.', conditions: [
  { id: 'c1', label: 'Student', definition_quote: 'students', requirement: 'required', reason: 'Explicit target', question: 'Are you currently a student?' },
  { id: 'c2', label: 'Purchase intent', definition_quote: 'Brisbane CBD purchase', requirement: 'required', reason: 'Explicit intent', question: 'Do you want to buy a property in Brisbane CBD?' },
  { id: 'c3', label: 'Limited deposit', definition_quote: 'limited deposit', requirement: 'required', reason: 'Target need', question: 'How much do you have for a deposit?' },
  { id: 'c4', label: 'Parents investment', definition_quote: 'parents investment', requirement: 'optional', reason: 'Additional support', question: 'Are your parents interested in investing in a property?' },
], required: { all: ['c1', 'c2', 'c3'] } };
const quotes = ['I am a student.', 'I want to buy a Brisbane CBD property.', 'I have a limited deposit.', 'My parents want to invest.'];
function answer(states: ConditionState[], identity_id = 'ST') { return { identity_id, summary: 'Assessment based on recorded conditions.', conditions: states.map((status, i) => ({ condition_id: `c${i + 1}`, status, explanation: status === 'unknown' ? 'Not recorded.' : 'Explicit statement.', evidence: status === 'unknown' ? [] : [{ source_id: 'identity:detail:1', quote: quotes[i] }] })) }; }
test('complete, optional unknown, required unknown and required failure have deterministic decisions', () => {
  assert.equal(assessConditions(candidate, plan, answer(['matched','matched','matched','matched']), scorePolicy('Find candidates')).status, 'match');
  const partial = assessConditions(candidate, plan, answer(['matched','matched','matched','unknown']), scorePolicy('Find candidates'));
  assert.equal(partial.status, 'match'); assert.equal(partial.evaluation?.score, 100); assert.equal(partial.evaluation?.coverage, 75);
  assert.equal(assessConditions(candidate, plan, answer(['matched','unknown','matched','matched']), scorePolicy('Find candidates')).status, 'insufficient_info');
  assert.equal(assessConditions(candidate, plan, answer(['not_matched','matched','matched','matched']), scorePolicy('70% match')).status, 'no_match');
});
test('unknown purchase intent is not established by Brisbane keyword; unsupported and foreign citations fail', () => {
  const unknown = answer(['unknown','unknown','unknown','unknown']);
  const actual = { ...candidate, sources: [{ source_id: 'identity:location', kind: 'identity' as const, text: 'location: Brisbane' }] };
  const result = assessConditions(actual, plan, unknown, scorePolicy('80% match'));
  assert.equal(result.status, 'insufficient_info'); assert.equal(result.evaluation?.score, 0);
  assert.throws(() => assessConditions(actual, plan, answer(['matched','matched','matched','matched']), scorePolicy('80% match')));
  assert.throws(() => assessConditions(candidate, plan, { ...unknown, identity_id: 'OTHER' }, scorePolicy('80% match')));
});
test('AND/OR alternatives retain three-valued logic and do not penalize another valid audience', () => {
  const alternatives = { ...plan, required: { any: [{ all: ['c1','c2'] }, 'c3'] } };
  const checked = parsePlan(alternatives);
  const alternative = assessConditions(candidate, checked, answer(['not_matched','unknown','matched','unknown']), scorePolicy('90% match'));
  assert.equal(alternative.status, 'match'); assert.deepEqual(alternative.unknowns, [plan.conditions[3].question]);
  const shared = parsePlan({ ...plan, required: undefined, required_alternatives: [['c1', 'c2'], ['c3', 'c2']] });
  assert.equal(assessConditions(candidate, shared, answer(['matched','matched','not_matched','unknown']), scorePolicy('90% match')).status, 'match');
  assert.equal(assessConditions(candidate, checked, answer(['not_matched','matched','unknown','unknown']), scorePolicy('80% match')).status, 'insufficient_info');
  assert.throws(() => parsePlan({ ...plan, required: { all: ['c1', 'c1', 'c2'] } }));
  assert.throws(() => parsePlan({ ...plan, required: { all: ['c1','c2','c3','c4'] } }));
});
test('threshold defaults, explicit overrides, configurable strong match and weight policy', () => {
  assert.equal(scorePolicy('Find buyers with 20% deposits', {}).threshold, 80);
  assert.equal(scorePolicy('Find identities with at least a 70% match.', {}).threshold, 70);
  assert.equal(scorePolicy('Find identities with at least a 90% match.', {}).threshold, 90);
  assert.throws(() => scorePolicy('Find strong matches only.', {}), { status: 400 });
  assert.equal(scorePolicy('Find strong matches only.', { MATCHER_STRONG_MATCH_THRESHOLD: '92' }).threshold, 92);
  const optional = { ...plan, conditions: plan.conditions.map(c => ({ ...c, requirement: 'optional' as const })), required: null };
  const row = answer(['matched','matched','matched','not_matched']);
  assert.equal(assessConditions(candidate, optional, row, scorePolicy('70% match')).status, 'match');
  assert.equal(assessConditions(candidate, optional, row, scorePolicy('90% match')).status, 'no_match');
  assert.throws(() => scorePolicy('70% match and 90% match'), { status: 400 });
});
test('one batched call, no forced matches, per-identity validation failure stays separate', async () => {
  let calls = 0;
  const result = await matchConditions({ candidates: [candidate, { ...candidate, identity_id: 'LO' }], total_identities: 2, errors: [] }, definition, { async complete() {
    calls++; return { plan, assessments: [answer(['unknown','unknown','unknown','unknown']), { ...answer(['matched','matched','matched','matched'], 'LO'), conditions: [] }] };
  } });
  assert.equal(calls, 1); assert.equal(result.matches.length, 0); assert.equal(result.insufficient_info.length, 1); assert.equal(result.errors[0].identity_id, 'LO');
});
test('uncertain candidates generate questions, writes have no extra AI calls and failures are visible', async () => {
  const result = await matchConditions({ candidates: [candidate], total_identities: 1, errors: [] }, definition, { async complete() { return { plan, assessments: [answer(['matched','matched','matched','unknown'])] }; } });
  const requests: unknown[] = [];
  await recordMatchingQuestions(result, {}, async (_url, init) => { requests.push(JSON.parse(init!.body as string)); return Response.json({ created: 1 }); });
  assert.equal(requests.length, 1); assert.match(JSON.stringify(requests), /Are your parents/);
  await recordMatchingQuestions(result, {}, async () => new Response('', { status: 500 }));
  assert.equal(result.warnings?.length, 1); assert.equal(result.matches.length, 1);
  result.matches[0].evaluation!.conditions.forEach(c => c.status = 'unknown');
  await recordMatchingQuestions(result, {}, async (_url, init) => { assert.equal(JSON.parse(init!.body as string).questions.length, 4); return Response.json({ created: 4 }); });
  assert.equal(result.warnings?.length, 1);
});
test('compact assessments preserve citations and require explicit, unique classification of every condition', () => {
  const compact = { identity_id: 'ST', conditions: [{ condition_id: 'c1', status: 'matched', explanation: 'Recorded.', evidence: [{ source_id: 's0', quote: quotes[0] }] }], unknown_conditions: ['c2','c3','c4'] };
  const evaluate = (raw: unknown) => assessConditions(candidate, plan, expandAssessment(candidate, plan, raw), scorePolicy(definition));
  const result = evaluate(compact);
  assert.equal(evaluate({ identity_id: 'ST', unknown_conditions: ['c1','c2','c3','c4'] }).status, 'insufficient_info');
  assert.throws(() => evaluate({ identity_id: 'ST', unknown_conditions: ['c1','c2','c3'] }));
  assert.equal(evaluate({ ...compact, conditions: undefined, known_conditions: compact.conditions }).status, 'insufficient_info');
  assert.throws(() => evaluate({ ...compact, known_conditions: compact.conditions }));
  assert.equal(result.status, 'insufficient_info');
  assert.equal(result.evidence[0].source_id, 'identity:detail:1');
  assert.match(result.summary, /Not yet confirmed: Purchase intent/);
  assert.throws(() => evaluate({ ...compact, unknown_conditions: ['c2','c3'] }));
  assert.throws(() => evaluate({ ...compact, unknown_conditions: ['c1','c2','c3'] }));
  assert.throws(() => evaluate({ ...compact, unknown_conditions: ['c2','c3','foreign'] }));
  assert.throws(() => evaluate({ ...compact, conditions: [{ ...compact.conditions[0], evidence: [{ source_id: 's99', quote: quotes[0] }] }] }));
  assert.throws(() => evaluate({ ...compact, conditions: [{ ...compact.conditions[0], evidence: [{ source_id: 's0', quote: 'Invented fact.' }] }] }));
});
test('condition extraction must cite the definition, and failed interpretations are not cached', async () => {
  assert.doesNotThrow(() => parsePlan(plan, definition));
  const invented = { ...plan, conditions: plan.conditions.map((c, i) => i ? c : { ...c, definition_quote: 'Must live in Brisbane' }) };
  assert.throws(() => parsePlan(invented, definition), /not grounded/);
  const cache = new Map<string, ConditionPlan>();
  const result = await matchConditions({ candidates: [candidate], total_identities: 1, errors: [] }, definition, { async complete() { return { plan: invented, assessments: [answer(['matched','matched','matched','matched'])] }; } }, undefined, cache);
  assert.equal(result.complete, false); assert.equal(cache.size, 0);
});
test('reuse only exact-definition plans; re-evaluate fresh facts once and isolate returned plans from cache', async () => {
  const cache = new Map<string, ConditionPlan>(); let calls = 0;
  const snapshot = { candidates: [candidate], total_identities: 1, errors: [] };
  const first = await matchConditions(snapshot, definition, { async complete(_system, input) {
    calls++; assert.ok(record(input)); assert.equal(input.supplied_plan, undefined);
    return { plan, assessments: [answer(['matched','matched','matched','matched'])] };
  } }, undefined, cache);
  assert.equal(first.matches.length, 1); assert.equal(first.metrics?.plan_cache_hit, 0);
  first.plan!.conditions[0].label = 'Mutated result';
  const fresh = { ...candidate, profile_revision: 'r2', sources: [{ ...candidate.sources[0], text: 'I am not a student.' }] };
  const second = await matchConditions({ ...snapshot, candidates: [fresh] }, definition, { async complete(_system, input) {
    calls++; assert.ok(record(input)); assert.deepEqual(input.supplied_plan, plan);
    assert.ok(Array.isArray(input.candidate_identities));
    assert.equal(input.candidate_identities[0].sources[0].text, fresh.sources[0].text);
    return { plan: { bogus: 'Must be ignored' }, assessments: [{ identity_id: 'ST', conditions: [{ condition_id: 'c1', status: 'not_matched', explanation: 'Explicit denial.', evidence: [{ source_id: 's0', quote: 'I am not a student.' }] }], unknown_conditions: ['c2','c3','c4'] }] };
  } }, undefined, cache);
  assert.equal(second.non_matches[0].profile_revision, 'r2'); assert.equal(second.metrics?.plan_cache_hit, 1);
  second.plan!.conditions[0].label = 'Another mutation'; assert.deepEqual(cache.get(definition), plan);
  await matchConditions(snapshot, definition + ' Please.', { async complete(_system, input) {
    calls++; assert.ok(record(input)); assert.equal(input.supplied_plan, undefined); return { plan, assessments: [answer(['matched','matched','matched','matched'])] };
  } }, undefined, cache);
  assert.equal(calls, 3); assert.equal(cache.size, 2);
});

test('explicit match percentage overrides prose while preserving mandatory and unknown gates', () => {
  const request = { criteria: '80% match', evaluation_mode: 'conditions' };
  for (const threshold of [-1, 101, NaN, Infinity, '80', null]) assert.throws(() => parseMatchingRequest({ ...request, match_threshold: threshold }), { status: 400 });
  for (const threshold of [0, 50, 80, 100]) {
    assert.equal(parseMatchingRequest({ ...request, match_threshold: threshold }).match_threshold, threshold);
    assert.equal(scorePolicy('80% match and 90% match', {}, threshold).threshold, threshold);
  }
  const row = answer(['matched', 'matched', 'matched', 'not_matched']);
  assert.equal(assessConditions(candidate, plan, row, scorePolicy('80% match', {}, 50)).status, 'match');
  assert.equal(assessConditions(candidate, plan, row, scorePolicy('50% match', {}, 80)).status, 'no_match');
  assert.equal(assessConditions(candidate, plan, answer(['unknown','unknown','unknown','unknown']), scorePolicy('', {}, 0)).status, 'insufficient_info');
  assert.equal(assessConditions(candidate, plan, answer(['not_matched','matched','matched','matched']), scorePolicy('', {}, 0)).status, 'no_match');
});
