import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseResearchQuery, researchTwin } from './research.ts';
import type { TwinContext } from './contracts.ts';
const context: TwinContext = { identity_id: 'AA', display_name: 'Synthetic Alex', identity_revision: 'r2', input_revision: 'i3', include_profile: true, private_topics: [], sources: [
  { id: 'preference:hiking', kind: 'preference', research_kind: 'interest', text: 'Enjoys hiking.' },
  { id: 'observation:shop', kind: 'observation', text: 'Asked about boots.', source_identity_id: 'SHOP', created_at: '2026-12-07T00:00:00Z' },
] };
const query = { criteria: 'Enjoys hiking', question: 'What interests support this search?' };
const candidate = { matching_evidence: [{ source_id: 'preference:hiking', quote: 'Enjoys hiking.' }], status: 'match', reply: 'Their recorded preference is hiking.', evidence: [{ source_id: 'preference:hiking', quote: 'Enjoys hiking.' }], unknowns: [] };
test('research keeps server identity, current revisions, citations and independent review without owner-preview policy', async () => {
  const before = JSON.stringify(context); let calls = 0;
  const result = await researchTwin(context, query, { async complete(system, input) {
    assert.match(system, /NOT Buddy/); assert.match(system, /likes, dislikes, wishes and goals/); assert.doesNotMatch(system, /owner.s private preview/);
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
test('source-shaped evidence is normalized only after owned exact-text validation and independent review', async () => {
  const copied = { source_id: 'preference:hiking', kind: 'identity', text: 'Enjoys hiking.' };
  let calls = 0;
  const answer = await researchTwin(context, query, { async complete(_system, input) {
    if (++calls === 1) return { ...candidate, evidence: [copied], matching_evidence: [copied] };
    const reviewed = (input as { candidate: typeof candidate }).candidate;
    assert.deepEqual(reviewed.matching_evidence, candidate.matching_evidence);
    assert.deepEqual(reviewed.evidence, [{ ...candidate.evidence[0], kind: 'preference' }]);
    return { approved: true };
  } });
  assert.equal(answer.status, 'match'); assert.equal(calls, 2); assert.deepEqual(answer.unknowns, []);
  for (const wrong of [
    { ...copied, source_id: 'foreign' }, { ...copied, text: 'Enjoys camping.' },
    { ...copied, text: '' }, { ...copied, quote: '' }, { ...copied, quote: 'Invented', text: 'Enjoys hiking.' },
  ]) {
    for (const value of [{ ...candidate, evidence: [wrong] }, { ...candidate, matching_evidence: [wrong] }]) {
      calls = 0;
      await assert.rejects(researchTwin(context, query, { async complete() { calls++; return value; } }), { status: 502 });
      assert.equal(calls, 1);
    }
  }
  calls = 0;
  await assert.rejects(researchTwin(context, query, { async complete() { return ++calls === 1 ? { ...candidate, evidence: [copied], matching_evidence: [copied] } : { approved: false }; } }), { status: 502 });
  assert.equal(calls, 2);
});
test('matching evidence may quote a nonempty substring of the same verified preference, never another source or invented text', async () => {
  for (const matching_evidence of [
    [{ source_id: 'preference:hiking', quote: 'hiking' }],
    [{ source_id: 'preference:hiking', quote: '' }],
    [{ source_id: 'preference:hiking', quote: 'Enjoys camping.' }],
    [{ source_id: 'observation:shop', quote: 'hiking' }],
  ]) {
    let calls = 0;
    const promise = researchTwin(context, query, { async complete() { return ++calls === 1 ? { ...candidate, matching_evidence } : { approved: true }; } });
    if (matching_evidence[0].source_id === 'preference:hiking' && matching_evidence[0].quote === 'hiking') {
      assert.equal((await promise).status, 'match'); assert.equal(calls, 2);
    } else { await assert.rejects(promise, { status: 502 }); assert.equal(calls, 1); }
  }
});
test('external answers and verifier receive only eligible evidence, including goals', async () => {
  const full: TwinContext = { ...context, sources: [...context.sources,
    { id: 'preference:goal', kind: 'preference', research_kind: 'goal', text: 'Learn French' },
    { id: 'preference:wish', kind: 'preference', research_kind: 'wish', text: 'I wish I could try screen golf' },
    { id: 'identity:location', kind: 'identity', text: 'Private location' },
    { id: 'preference:value', kind: 'preference', text: 'Private value' }] };
  let calls = 0;
  const answer = await researchTwin(full, query, { async complete(_, input) {
    assert.deepEqual((input as TwinContext).sources.map(s => s.id), ['preference:hiking', 'preference:goal', 'preference:wish']);
    assert.doesNotMatch(JSON.stringify(input), /Private location|Private value|SHOP|boots/);
    return ++calls === 1 ? candidate : { approved: true };
  } });
  assert.equal(answer.coverage.identity, 0);
  assert.equal(answer.coverage.observation, 0);
  for (const source of full.sources.filter(s => !s.research_kind)) {
    await assert.rejects(researchTwin(full, query, { async complete() {
      return { ...candidate, status: 'insufficient_info', matching_evidence: [], unknowns: ['Missing interest'],
        evidence: [{ source_id: source.id, quote: source.text }] };
    } }), { status: 502 });
  }
  assert.throws(() => parseResearchQuery({ criteria: '', question: 'Hello' }), { status: 400 });
  assert.throws(() => parseResearchQuery({ criteria: 'hiking', question: 'x'.repeat(6001) }), { status: 400 });
});
