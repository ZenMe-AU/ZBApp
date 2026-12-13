import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseQuery, parseSearch } from './contracts.ts';
import { queryTwins, search, transport } from './research.ts';
const criteria = 'Enjoys hiking';
const evidence = [{ source_id: 'preference:hiking', quote: 'Enjoys hiking.' }];
const assessment = (id: string, status = 'match') => ({ identity_id: id, display_name: `Synthetic ${id}`, profile_revision: 'r1', status, summary: 'Recorded hiking preference.', evidence, unknowns: status === 'insufficient_info' ? ['Budget'] : [] });
const response = () => ({ request_id: 'request1', created_at: '2026-12-07T00:00:00Z', criteria, total_identities: 4, evaluated_identities: 3, complete: false,
  matches: [assessment('AA')], non_matches: [assessment('BB', 'no_match')], insufficient_info: [assessment('CC', 'insufficient_info')], errors: [{ identity_id: 'DD', message: 'PRIVATE_PROVIDER_PAYLOAD' }] });
test('Expert and Research forward measured timings and tokens; absent usage remains absent', async () => {
  const metrics = { ai_calls: 1, total_ms: 100, prompt_tokens: 123, completion_tokens: 45, total_tokens: 168 };
  for (const request of [{ criteria }, { criteria, evaluation_mode: 'conditions' as const }]) {
    assert.deepEqual((await search(request, async () => ({ ...response(), metrics }))).metrics, metrics);
    assert.equal((await search(request, async () => response())).metrics, undefined);
    await assert.rejects(search(request, async () => ({ ...response(), metrics: { total_tokens: -1 } })), { status: 502 });
  }
});
test('search calls only Matcher, preserves all classifications and source revision, sanitizes upstream errors', async () => {
  const result = await search({ criteria }, async (service, path, body) => {
    assert.equal(service, 'Matcher'); assert.equal(path, '/api/v1/matches'); assert.deepEqual(body, { criteria }); return response();
  });
  assert.equal(result.findings.length, 4); assert.equal(result.findings[0].revision, 'r1'); assert.equal(result.complete, false);
  assert.deepEqual(result.findings.map(f => f.status), ['match', 'no_match', 'insufficient_info', 'error']);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_PROVIDER_PAYLOAD/);
});
test('invalid, duplicated or incomplete Matcher responses cannot replace findings', async () => {
  for (const raw of [{ ...response(), total_identities: 9 }, { ...response(), complete: true },
    { ...response(), errors: [{ identity_id: 'AA' }] }, { ...response(), matches: [assessment('../escape')] },
    { ...response(), matches: [{ ...assessment('AA'), evidence: [] }] }]) {
    await assert.rejects(search({ criteria }, async () => raw), { status: 502 });
  }
});

test('preference-only guidance accepts empty zero-score evaluations, never fabricated positive scores', async () => {
  const row = { ...assessment('AA', 'insufficient_info'), evidence: [], unknowns: ['Search by preferences.'], evaluation: { score: 0, threshold: 80, coverage: 0, required_status: 'unknown', conditions: [], explanation: 'Attributes are excluded.' } };
  const raw = { ...response(), total_identities: 1, evaluated_identities: 1, complete: true, matches: [], non_matches: [], insufficient_info: [row], errors: [], plan: { target: 'Residents', interpretation: 'Location is an attribute.', conditions: [], required: null } };
  const result = await search({ criteria }, async () => raw);
  assert.deepEqual(result.plan!.conditions, []); assert.equal(result.findings[0].evaluation!.score, 0);
  row.evaluation.score = 100;
  await assert.rejects(search({ criteria }, async () => raw), { status: 502 });
});
test('IDT queries are bound to selected identities, use two workers, keep errors and preserve current evidence', async () => {
  let active = 0, peak = 0;
  const result = await queryTwins({ criteria, question: 'What supports this?', identity_ids: ['AA', 'BB', 'CC', 'DD'] }, async (service, path, body) => {
    assert.equal(service, 'IDT'); assert.deepEqual(body, { criteria, question: 'What supports this?' });
    active++; peak = Math.max(peak, active); await new Promise(r => setTimeout(r, 5)); active--;
    const id = path.split('/').at(-2);
    if (id === 'DD') throw new Error('PRIVATE_SECRET');
    return { identity_id: id === 'CC' ? 'OTHER' : id, display_name: `Synthetic ${id}`, identity_revision: 'fresh', input_revision: 'observations', computed_at: '2026-12-07T00:00:00Z',
      status: id === 'AA' ? 'match' : 'insufficient_info', reply: 'Current finding.', evidence: id === 'AA' ? evidence : [], unknowns: id === 'AA' ? [] : ['Hiking preference'] };
  });
  assert.equal(peak, 2); assert.equal(result.complete, false); assert.deepEqual(result.findings.map(f => f.identity_id), ['AA', 'BB', 'CC', 'DD']);
  assert.deepEqual(result.findings.map(f => f.status), ['match', 'insufficient_info', 'error', 'error']);
  assert.equal(result.findings[0].revision, 'fresh'); assert.doesNotMatch(JSON.stringify(result), /PRIVATE_SECRET/);
});
test('requests reject empty criteria, duplicate and unsafe IDs; transport restricts dependencies and sanitizes failures', async () => {
  for (const input of [{ criteria: '' }, { criteria: 'x'.repeat(6001) }]) assert.throws(() => parseSearch(input), { status: 400 });
  for (const ids of [[], ['AA', 'AA'], ['../AA']]) assert.throws(() => parseQuery({ criteria, question: 'Q', identity_ids: ids }), { status: 400 });
  let calls = 0;
  await assert.rejects(transport({ QFF_MATCHER_API_URL: 'https://example.com' }, async () => { calls++; return new Response(); })('Matcher', '/api/v1/matches', {}), { status: 503 });
  assert.equal(calls, 0);
  await assert.rejects(transport({}, async () => new Response('PRIVATE_SECRET', { status: 500 }))('Matcher', '/api/v1/matches', {}), error => !String(error).includes('PRIVATE_SECRET'));
});

test('known failure reasons survive Matcher and IDT transport while arbitrary payloads stay private', async () => {
  const raw = response();
  raw.errors[0].message = 'The matching evidence review did not approve this assessment.';
  const result = await search({ criteria }, async () => raw);
  assert.match(result.findings.at(-1)!.summary, /evidence review did not approve/);
  const call = transport({}, async () => new Response(JSON.stringify({ error: 'The digital twin took too long to respond. Please retry.' }), { status: 504 }));
  const twins = await queryTwins({ criteria, question: 'Why?', identity_ids: ['AA'] }, call);
  assert.match(twins.findings[0].summary, /timed out/);
  for (const error of ['PRIVATE_PROVIDER_PAYLOAD', 'constructor', '__proto__']) {
    const unsafe = transport({}, async () => new Response(JSON.stringify({ error }), { status: 502 }));
    await assert.rejects(unsafe('IDT', '/research', {}), e => e instanceof Error && !e.message.includes(error));
  }
});

test('search keeps a validated match percentage for the Matcher request', () => {
  assert.deepEqual(parseSearch({ criteria: 'Golf', match_threshold: 50 }), { criteria: 'Golf', match_threshold: 50 });
  for (const value of [-1, 101, NaN, Infinity, '80', null]) assert.throws(() => parseSearch({ criteria: 'Golf', match_threshold: value }), { status: 400 });
});

test('condition validation diagnostics survive the Matcher adapter as errors, never non-matches', async () => {
  for (const [message, expected] of [
    ['The AI assessment omitted, duplicated or conflicted on a condition.', /missing, duplicate or conflicting/],
    ['The AI assessment returned malformed evidence.', /incorrectly formatted evidence/],
    ['The AI assessment cited a source outside this identity.', /does not belong to this identity/],
    ['The AI assessment quote did not exactly match the saved source.', /differs from the saved source/],
    ['The AI assessment made a known judgment without evidence.', /without supporting evidence/],
  ] as const) {
    const raw = response(); raw.errors[0].message = message;
    const result = await search({ criteria }, async () => raw);
    assert.equal(result.findings.at(-1)!.status, 'error');
    assert.match(result.findings.at(-1)!.summary, expected);
  }
});
