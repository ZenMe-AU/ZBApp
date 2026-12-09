import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseResearchQuery, researchTwin } from './research.ts';
import type { TwinContext } from './contracts.ts';
const context: TwinContext = { identity_id: 'AA', display_name: 'Synthetic Alex', identity_revision: 'r2', input_revision: 'i3', include_profile: true, private_topics: [], sources: [
  { id: 'preference:hiking', kind: 'preference', text: 'Enjoys hiking.' },
  { id: 'observation:shop', kind: 'observation', text: 'Asked about boots.', source_identity_id: 'SHOP', created_at: '2026-12-07T00:00:00Z' },
] };
const query = { criteria: 'Enjoys hiking', question: 'What interests support this search?' };
const candidate = { status: 'match', reply: 'Their recorded preference is hiking.', evidence: [{ source_id: 'preference:hiking', quote: 'Enjoys hiking.' }], unknowns: [] };
test('research keeps server identity, current revisions, citations and independent review without owner-preview policy', async () => {
  const before = JSON.stringify(context); let calls = 0;
  const result = await researchTwin(context, query, { async complete(system, input) {
    assert.match(system, /NOT Buddy/); assert.match(system, /no security filtering/); assert.doesNotMatch(system, /owner.s private preview/);
    assert.equal((input as typeof query).criteria, query.criteria);
    return ++calls === 1 ? { ...candidate, identity_id: 'OTHER' } : { approved: true };
  } });
  assert.equal(result.identity_id, 'AA'); assert.equal(result.identity_revision, 'r2'); assert.equal(result.input_revision, 'i3'); assert.equal(calls, 2);
  assert.equal(JSON.stringify(context), before);
});
test('research fails closed for fabricated quotes, missing evidence, unsupported classifications and missing unknowns', async () => {
  for (const value of [ { ...candidate, evidence: [] }, { ...candidate, evidence: [{ source_id: 'preference:hiking', quote: 'Has a large budget.' }] },
    { ...candidate, status: 'insufficient_info' }, { ...candidate, status: 'grounded' } ]) {
    await assert.rejects(researchTwin(context, query, { async complete() { return value; } }), { status: 502 });
  }
  let calls = 0;
  await assert.rejects(researchTwin(context, query, { async complete() { return ++calls === 1 ? candidate : { approved: false }; } }), { status: 502 });
  calls = 0;
  const uncertain = await researchTwin(context, query, { async complete() { return ++calls === 1 ? { ...candidate, status: 'insufficient_info', evidence: [], unknowns: ['Hiking preference is not recorded.'] } : { approved: true }; } });
  assert.equal(uncertain.status, 'insufficient_info');
});
test('research preserves observation attribution and validates requests', async () => {
  let calls = 0;
  const answer = await researchTwin(context, query, { async complete() { return ++calls === 1 ? { status: 'insufficient_info', reply: 'SHOP reported an enquiry about boots; this is unverified.', evidence: [{ source_id: 'observation:shop', quote: 'Asked about boots.' }], unknowns: ['Confirmed hiking preference'] } : { approved: true }; } });
  assert.equal(answer.evidence[0].source_identity_id, 'SHOP');
  assert.throws(() => parseResearchQuery({ criteria: '', question: 'Hello' }), { status: 400 });
  assert.throws(() => parseResearchQuery({ criteria: 'hiking', question: 'x'.repeat(6001) }), { status: 400 });
});
