import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessConditions, expandAssessment, matchConditions, parsePlan, scorePolicy, type ConditionPlan, type ConditionState } from './conditions.ts';
import { recordMatchingQuestions } from './missing-info.ts';
import { record, parseMatchingRequest, type MatchingCandidate } from './contracts.ts';
const candidate: MatchingCandidate = { identity_id: 'ST', display_name: 'Synthetic Student', profile_revision: 'r1', sources: [{ source_id: 'preference:property', kind: 'preference', text: 'I enjoy studying. I want to buy a Brisbane CBD property. I prefer paying in instalments. I want a property investment.' }] };
const definition = 'Find people who enjoy studying and want a Brisbane CBD purchase with instalment payments; preferably property investment. 80% match';
const plan: ConditionPlan = { target: 'People seeking property', interpretation: 'Requester is an agent; targets are buyers, not agents.', conditions: [
  { id: 'c1', label: 'Enjoys studying', definition_quote: 'enjoy studying', requirement: 'required', reason: 'Explicit target', question: 'Do you enjoy studying?' },
  { id: 'c2', label: 'Purchase intent', definition_quote: 'Brisbane CBD purchase', requirement: 'required', reason: 'Explicit intent', question: 'Do you want to buy a property in Brisbane CBD?' },
  { id: 'c3', label: 'Instalment preference', definition_quote: 'instalment payments', requirement: 'required', reason: 'Target need', question: 'Do you prefer instalment payments?' },
  { id: 'c4', label: 'Investment interest', definition_quote: 'property investment', requirement: 'optional', reason: 'Additional support', question: 'Do you want a property investment?' },
], required: { all: ['c1', 'c2', 'c3'] } };
const quotes = ['I enjoy studying.', 'I want to buy a Brisbane CBD property.', 'I prefer paying in instalments.', 'I want a property investment.'];
function answer(states: ConditionState[], identity_id = 'ST') { return { identity_id, summary: 'Assessment based on recorded conditions.', conditions: states.map((status, i) => ({ condition_id: `c${i + 1}`, status, explanation: status === 'unknown' ? 'Not recorded.' : 'Explicit statement.', evidence: status === 'unknown' ? [] : [{ source_id: 'preference:property', quote: quotes[i] }] })) }; }
test('complete, optional unknown, required unknown and required failure have deterministic decisions', () => {
  assert.equal(assessConditions(candidate, plan, answer(['matched','matched','matched','matched']), scorePolicy('Find candidates')).status, 'match');
  const partial = assessConditions(candidate, plan, answer(['matched','matched','matched','unknown']), scorePolicy('Find candidates'));
  assert.equal(partial.status, 'insufficient_info'); assert.equal(partial.evaluation?.score, 75); assert.equal(partial.evaluation?.coverage, 75);
  assert.equal(assessConditions(candidate, plan, answer(['matched','matched','matched','unknown']), scorePolicy('75% match')).status, 'match');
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
  assert.equal(alternative.status, 'insufficient_info'); assert.equal(alternative.evaluation?.score, 50); assert.deepEqual(alternative.unknowns, [plan.conditions[3].question]);
  const shared = parsePlan({ ...plan, required: undefined, required_alternatives: [['c1', 'c2'], ['c3', 'c2']] });
  assert.equal(assessConditions(candidate, shared, answer(['matched','matched','not_matched','unknown']), scorePolicy('90% match')).status, 'insufficient_info');
  assert.equal(assessConditions(candidate, shared, answer(['matched','matched','not_matched','matched']), scorePolicy('90% match')).status, 'match');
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
    calls++; return { plan: { ...plan, shared_required_ids: [] }, assessments: [answer(['unknown','unknown','unknown','unknown']), { ...answer(['matched','matched','matched','matched'], 'LO'), conditions: [] }] };
  } });
  assert.equal(calls, 1); assert.equal(result.matches.length, 0); assert.equal(result.insufficient_info.length, 1); assert.equal(result.errors[0].identity_id, 'LO');
});
test('uncertain candidates generate questions, writes have no extra AI calls and failures are visible', async () => {
  const result = await matchConditions({ candidates: [candidate], total_identities: 1, errors: [] }, definition, { async complete() { return { plan: { ...plan, shared_required_ids: [] }, assessments: [answer(['matched','matched','matched','unknown'])] }; } });
  const requests: unknown[] = [];
  await recordMatchingQuestions(result, {}, async (_url, init) => { requests.push(JSON.parse(init!.body as string)); return Response.json({ created: 1 }); });
  assert.equal(requests.length, 1); assert.match(JSON.stringify(requests), /Do you want a property investment/);
  await recordMatchingQuestions(result, {}, async () => new Response('', { status: 500 }));
  assert.equal(result.warnings?.length, 1); assert.equal(result.insufficient_info.length, 1);
  result.insufficient_info[0].evaluation!.conditions.forEach(c => c.status = 'unknown');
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
  assert.equal(result.evidence[0].source_id, 'preference:property');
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
  const result = await matchConditions({ candidates: [candidate], total_identities: 1, errors: [] }, definition, { async complete() { return { plan: { ...invented, shared_required_ids: [] }, assessments: [answer(['matched','matched','matched','matched'])] }; } }, undefined, cache);
  assert.equal(result.complete, false); assert.equal(cache.size, 0);
});
test('reuse only exact-definition plans; re-evaluate fresh facts once and isolate returned plans from cache', async () => {
  const cache = new Map<string, ConditionPlan>(); let calls = 0;
  const snapshot = { candidates: [candidate], total_identities: 1, errors: [] };
  const first = await matchConditions(snapshot, definition, { async complete(_system, input) {
    calls++; assert.ok(record(input)); assert.equal(input.supplied_plan, undefined);
    return { plan: { ...plan, shared_required_ids: [] }, assessments: [answer(['matched','matched','matched','matched'])] };
  } }, undefined, cache);
  assert.equal(first.matches.length, 1); assert.equal(first.metrics?.plan_cache_hit, 0);
  first.plan!.conditions[0].label = 'Mutated result';
  const fresh = { ...candidate, profile_revision: 'r2', sources: [{ ...candidate.sources[0], text: 'I dislike studying.' }] };
  const second = await matchConditions({ ...snapshot, candidates: [fresh] }, definition, { async complete(_system, input) {
    calls++; assert.ok(record(input)); assert.deepEqual(input.supplied_plan, plan);
    assert.ok(Array.isArray(input.candidate_identities));
    assert.equal(input.candidate_identities[0].sources[0].text, fresh.sources[0].text);
    return { plan: { bogus: 'Must be ignored' }, assessments: [{ identity_id: 'ST', conditions: [{ condition_id: 'c1', status: 'not_matched', explanation: 'Explicit denial.', evidence: [{ source_id: 's0', quote: 'I dislike studying.' }] }], unknown_conditions: ['c2','c3','c4'] }] };
  } }, undefined, cache);
  assert.equal(second.non_matches[0].profile_revision, 'r2'); assert.equal(second.metrics?.plan_cache_hit, 1);
  second.plan!.conditions[0].label = 'Another mutation'; assert.deepEqual(cache.get(definition), plan);
  await matchConditions(snapshot, definition + ' Please.', { async complete(_system, input) {
    calls++; assert.ok(record(input)); assert.equal(input.supplied_plan, undefined); return { plan: { ...plan, shared_required_ids: [] }, assessments: [answer(['matched','matched','matched','matched'])] };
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

test('redundant explicit unknown placeholders are merged without accepting conflicts or dropping evidence', () => {
  const unknowns = ['c2', 'c3', 'c4'];
  const raw = { identity_id: 'ST', known_conditions: [
    { condition_id: 'c1', status: 'matched', explanation: 'Recorded.', evidence: [{ source_id: 's0', quote: quotes[0] }] },
    ...unknowns.map(condition_id => ({ condition_id, status: 'unknown', explanation: '', evidence: [] })),
  ], unknown_conditions: unknowns };
  const evaluate = (value: unknown) => assessConditions(candidate, plan, expandAssessment(candidate, plan, value), scorePolicy(definition));
  const result = evaluate(raw);
  assert.equal(result.status, 'insufficient_info');
  assert.equal(result.evaluation!.conditions.length, 4);
  assert.equal(result.evidence[0].quote, quotes[0]);
  assert.equal(result.evaluation!.conditions.filter(c => c.status === 'unknown').length, 3);
  assert.equal(evaluate({ ...raw, unknown_conditions: undefined }).status, 'insufficient_info');
  assert.equal(evaluate({ identity_id: 'ST', conditions: plan.conditions.map(c => ({ condition_id: c.id, status: 'unknown' })) }).status, 'insufficient_info');
  assert.throws(() => evaluate({ ...raw, unknown_conditions: [...unknowns, 'c2'] }), /duplicated or conflicted/);
  assert.throws(() => evaluate({ ...raw, unknown_conditions: ['c1', ...unknowns] }), /duplicated or conflicted/);
  assert.throws(() => evaluate({ ...raw, known_conditions: [...raw.known_conditions, raw.known_conditions[1]] }), /duplicated or conflicted/);
  const withEvidence = structuredClone(raw); withEvidence.known_conditions[1].evidence = [{ source_id: 's0', quote: quotes[1] }];
  assert.throws(() => evaluate(withEvidence), /duplicated or conflicted/);
  assert.throws(() => evaluate({ identity_id: 'ST', known_conditions: [raw.known_conditions[0]], unknown_conditions: ['c2', 'c3'] }), /omitted/);
});

test('failed assessments retry, threshold changes reuse validated evidence and source changes invalidate it', async () => {
  const cache = new Map<string, ConditionPlan>();
  let calls = 0;
  const snapshot = { candidates: [candidate], total_identities: 1, errors: [] };
  const bad = answer(['matched','matched','matched','matched']); bad.conditions[0].evidence[0].quote = 'Invented private quote';
  const first = await matchConditions(snapshot, definition, { async complete() { calls++; return { plan: { ...plan, shared_required_ids: [] }, assessments: [bad] }; } }, scorePolicy('', {}, 50), cache);
  assert.equal(first.complete, false); assert.match(first.errors[0].message, /quote did not exactly match/);
  assert.doesNotMatch(first.errors[0].message, /Invented private quote/);
  assert.deepEqual(cache.get(definition), plan);
  for (const threshold of [80, 100]) {
    const result = await matchConditions(snapshot, definition, { async complete(_system, input) {
      calls++; assert.ok(record(input)); assert.deepEqual(input.supplied_plan, plan);
      return { assessments: [answer(['matched','matched','matched','matched'])] };
    } }, scorePolicy('', {}, threshold), cache);
    assert.equal(result.complete, true); assert.equal(result.metrics!.plan_cache_hit, 1);
    assert.equal(result.matches[0].evaluation!.score, 100); assert.equal(result.matches[0].evaluation!.threshold, threshold);
  }
  assert.equal(calls, 2);
  const changed = structuredClone(snapshot);
  changed.candidates[0].sources[0].text += ' Updated preference.';
  for (const threshold of [50, 50]) {
    const result = await matchConditions(changed, definition, { async complete() {
      calls++;
      return { assessments: [answer(['matched','matched','matched','matched'])] };
    } }, scorePolicy('', {}, threshold), cache);
    assert.equal(result.complete, true);
    assert.equal(result.metrics!.assessment_cache_hit, 0);
  }
  assert.equal(calls, 4);
});

test('assessment diagnostics distinguish missing evidence and foreign sources without exposing source content', () => {
  const raw = answer(['matched','matched','matched','matched']);
  raw.conditions[0].evidence = [];
  assert.throws(() => assessConditions(candidate, plan, raw, scorePolicy('')), /without evidence/);
  raw.conditions[0].evidence = [{ source_id: 'foreign', quote: 'Private text' }];
  assert.throws(() => assessConditions(candidate, plan, raw, scorePolicy('')), /outside this identity/);
});

test('Missing Info stays within the applicable customer branch, not the supplier role or other audience', async () => {
  const criteria = 'I am a real estate agent. Find home buyers preferring instalments OR people seeking investments. Both groups must want property in Brisbane CBD.';
  const values = [
    ['home', 'home buyers', 'Do you want to buy a home?'],
    ['instalments', 'preferring instalments', 'Do you prefer instalment payments?'],
    ['investment', 'people seeking investments', 'Do you want a property investment?'],
    ['location', 'want property in Brisbane CBD', 'Do you want property in Brisbane CBD?'],
  ];
  const sources = {
    PARENT: 'I want a property investment in Brisbane CBD.',
    STUDENT: 'I want to buy a home in Brisbane CBD.',
  };
  const candidates: MatchingCandidate[] = Object.entries(sources).map(([identity_id, text]) => ({ identity_id, display_name: identity_id, profile_revision: 'synthetic', sources: [{ source_id: 'preference:property', kind: 'preference', text }] }));
  let calls = 0;
  const result = await matchConditions({ candidates, total_identities: 2, errors: [] }, criteria, { async complete() {
    calls++;
    return {
      plan: { shared_required_ids: ['location'], target: 'Property customers', interpretation: 'Two wants; instalments apply only to the home-purchase alternative.',
        conditions: values.map(([id, definition_quote, question]) => ({ id, definition_quote, question, label: definition_quote, reason: 'Explicit customer condition', requirement: 'required' })),
        required_alternatives: [['home', 'instalments', 'location'], ['investment', 'location']],
      },
      assessments: candidates.map(c => ({ identity_id: c.identity_id,
        known_conditions: [c.identity_id === 'PARENT' ? 'investment' : 'home', 'location'].map(condition_id => ({ condition_id, status: 'matched', explanation: 'Recorded intent', evidence: [{ source_id: 's0', quote: c.sources[0].text }] })),
        unknown_conditions: c.identity_id === 'PARENT' ? ['home', 'instalments'] : ['investment', 'instalments'],
      })),
    };
  } });
  assert.equal(calls, 1); assert.equal(result.complete, true);
  assert.deepEqual(result.matches.map(c => c.identity_id), ['PARENT']);
  assert.deepEqual(result.insufficient_info.map(c => c.identity_id), ['STUDENT']);
  const requests: { url: string; body: { questions: { question: string }[] } }[] = [];
  await recordMatchingQuestions(result, {}, async (url, init) => { requests.push({ url: String(url), body: JSON.parse(init!.body as string) }); return Response.json({ created: 1 }); });
  assert.equal(requests.length, 1); assert.match(requests[0].url, /profiles\/STUDENT\//);
  assert.deepEqual(requests[0].body.questions.map(c => c.question), ['Do you prefer instalment payments?']);
});

test('shared requirements apply to every alternative even when AI omits them from a group', () => {
  const common = parsePlan({ ...plan, shared_required_ids: ['c2'], required: undefined, required_alternatives: [['c1', 'c2'], ['c3']] });
  const unknown = assessConditions(candidate, common, answer(['unknown', 'unknown', 'matched', 'matched']), scorePolicy('80% match'));
  assert.equal(unknown.status, 'insufficient_info');
  assert.equal(unknown.evaluation!.required_status, 'unknown');
  assert.equal(unknown.evaluation!.conditions.find(c => c.id === 'c2')!.applicable, true);
  assert.equal(assessConditions(candidate, common, answer(['unknown', 'not_matched', 'matched', 'matched']), scorePolicy('80% match')).status, 'no_match');
  assert.equal(assessConditions(candidate, common, answer(['unknown', 'matched', 'matched', 'matched']), scorePolicy('80% match')).status, 'match');
  for (const shared_required_ids of [['missing'], ['c4'], ['c2', 'c2'], 'c2']) assert.throws(() => parsePlan({ ...plan, shared_required_ids }));
});
test('a new provider plan must explicitly identify shared requirements before it can be cached', async () => {
  const cache = new Map<string, ConditionPlan>();
  const result = await matchConditions({ candidates: [candidate], total_identities: 1, errors: [] }, definition, { async complete() { return { plan, assessments: [answer(['matched','matched','matched','matched'])] }; } }, undefined, cache);
  assert.equal(result.complete, false); assert.equal(result.matches.length, 0); assert.equal(cache.size, 0);
});

test('Emma attributes do not establish friendship: zero score, unknown interest and a Buddy question', async () => {
  const emma: MatchingCandidate = { identity_id: 'ET', display_name: 'Synthetic Emma', profile_revision: 'r1', sources: [
    { source_id: 'identity:about', kind: 'identity', text: 'I am a university student living in Brisbane.' },
  ] };
  const criteria = 'I am a university student in Brisbane looking for friends';
  const result = await matchConditions({ candidates: [emma], total_identities: 1, errors: [] }, criteria, { async complete(system, input) {
    assert.match(system, /ONLY explicitly recorded preferences/);
    assert.ok(record(input)); assert.deepEqual(input.candidate_identities, [{ identity_id: 'ET', sources: [] }]);
    return { plan: { target: 'People interested in making friends', interpretation: 'Student status and residence are excluded.', shared_required_ids: [], required_alternatives: [['friends']],
      conditions: [{ id: 'friends', label: 'Wants to make friends', requirement: 'required', definition_quote: 'looking for friends', reason: 'The requested preference', question: 'Would you like to make new friends?' }] },
      assessments: [{ identity_id: 'ET', known_conditions: [], unknown_conditions: ['friends'] }] };
  } });
  assert.equal(result.complete, true); assert.equal(result.matches.length, 0);
  const row = result.insufficient_info[0]; assert.equal(row.evaluation!.score, 0); assert.equal(row.evaluation!.coverage, 0);
  let writes = 0;
  await recordMatchingQuestions(result, {}, async (_url, init) => { writes++; assert.equal(JSON.parse(init!.body as string).questions[0].question, 'Would you like to make new friends?'); return Response.json({ created: 1 }); });
  assert.equal(writes, 1);
});

test('attribute-only search returns a valid empty plan, no matches and no irrelevant Buddy questions', async () => {
  const result = await matchConditions({ candidates: [candidate], total_identities: 1, errors: [] }, 'Who lives in Brisbane?', { async complete() {
    return { plan: { target: 'Residents', interpretation: 'Residence is an attribute; search by preferences.', conditions: [], shared_required_ids: [], required_alternatives: [] }, assessments: [] };
  } }, scorePolicy('', {}, 0));
  assert.equal(result.complete, true); assert.equal(result.errors.length, 0); assert.equal(result.matches.length, 0);
  assert.equal(result.insufficient_info[0].evaluation!.score, 0); assert.equal(result.insufficient_info[0].evaluation!.required_status, 'unknown');
  await recordMatchingQuestions(result, {}, async () => { assert.fail('An out-of-scope search is not a missing personal fact'); });
});

test('attribute citations cannot score and zero supported preferences cannot match at a zero threshold', () => {
  const attributes = { ...candidate, sources: candidate.sources.map(s => ({ ...s, kind: 'identity' as const })) };
  assert.throws(() => assessConditions(attributes, plan, answer(['matched','matched','matched','matched']), scorePolicy('')), /personal attribute/);
  const optional = { ...plan, conditions: plan.conditions.map(c => ({ ...c, requirement: 'optional' as const })), required: null };
  const result = assessConditions(candidate, optional, answer(['not_matched','not_matched','not_matched','not_matched']), scorePolicy('', {}, 0));
  assert.equal(result.evaluation!.score, 0); assert.equal(result.status, 'no_match');
});

test("requested attributes cannot silently disappear and cannot be verified from private data", async () => {
  const mixed = "Find a billionaire who likes Chinese culture";
  assert.throws(() => parsePlan({ target: "People", interpretation: "Culture", ignored_attributes: ["billionaire"],
    conditions: [{ ...plan.conditions[0], definition_quote: "likes Chinese culture" }], required: "c1" }, mixed), /excluded/);
  const guarded: ConditionPlan = { ...plan, conditions: plan.conditions.map((c, i) => i === 0 ? { ...c, scope: 'unsupported' } : c) };
  const result = assessConditions(candidate, guarded, answer(['unknown','matched','matched','matched']), scorePolicy(''));
  assert.equal(result.status, 'insufficient_info'); assert.equal(result.evaluation!.score, 75);
  assert.throws(() => assessConditions(candidate, guarded, answer(['matched','matched','matched','matched']), scorePolicy('')), /unsupported/);
  await recordMatchingQuestions({ request_id: 'x', criteria: mixed, created_at: '', total_identities: 1, evaluated_identities: 1, complete: true,
    matches: [], non_matches: [], insufficient_info: [result], errors: [] }, {}, async () => { assert.fail('Must not solicit private attributes'); });
});
