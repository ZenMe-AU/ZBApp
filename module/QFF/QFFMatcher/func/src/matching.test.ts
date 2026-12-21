/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMatchingRequest, type MatchingCandidate } from "./contracts.ts";
import { loadCandidateSnapshot } from "./identity-source.ts";
import { matchCandidates } from "./matching.ts";
import { matchingProvider } from "./provider.ts";

const env = { QFF_FIXTURE_MODE: "1" };
const profile = (id: string, revision = "r1") => ({ profile_revision: revision, profile: {
  identity: { identity_id: id, name: `Synthetic ${id}`, location: "Brisbane", details: [{ label: "Transport", value: "Bicycle" }] },
  properties: { identity_id: id, preferences: [
    { preference_id: "p1", keyword: "Hiking", definition: "Dislikes difficult trails.", kind: "interest", personas: [{ persona: "", affinity: -0.8 }] },
    ...["boundary", "value"].map(kind => ({ preference_id: kind, kind, keyword: "EXCLUDED", definition: "EXCLUDED", personas: [], ...(kind === "want" ? { want_type: "wish" } : {}) })),
    { preference_id: "w", kind: "want", want_type: "wish", keyword: "Screen golf", definition: "I wish I could try screen golf", personas: [] },
    { preference_id: "g", kind: "want", want_type: "goal", keyword: "Learn French", definition: "Learn French", personas: [] },
    { preference_id: "p2", keyword: "Old", definition: "Superseded interest", kind: "interest", personas: [], superseded_by: "p1" },
  ] }, relations: { identity_id: id, relations: [] }, personas: { scripted: "TEST_NARRATIVE_SENTINEL" },
} });
const candidate = (id = "DT"): MatchingCandidate => ({ identity_id: id, display_name: `Synthetic ${id}`, profile_revision: "r1", sources: [{ source_id: "preference:p1", kind: "preference", text: "Enjoys mountain hiking." }] });
const query = parseMatchingRequest({ criteria: "Find people who enjoy hiking" });

test("reads every fixture through GET APIs, preserves signed context, excludes superseded preferences and reloads fresh data", async () => {
  const ids = Array.from({ length: 31 }, (_, i) => `fixture_${i}`);
  let revision = "r1"; const urls: string[] = [];
  const fetchFn: typeof fetch = async (url, options) => {
    assert.equal(options?.method, "GET"); assert.equal(options?.cache, "no-store");
    const path = new URL(String(url)).pathname; urls.push(path);
    return Response.json(path.endsWith("/profiles") ? { profile_ids: ids } : profile(path.split("/").at(-1)!, revision));
  };
  const first = await loadCandidateSnapshot(env, fetchFn);
  assert.equal(first.total_identities, 31); assert.equal(first.candidates.length, 31); assert.deepEqual(first.errors, []);
  assert.equal(urls.length, 32); assert.equal(first.candidates.at(-1)?.identity_id, "fixture_30");
  assert.match(JSON.stringify(first), /I wish I could try screen golf/); assert.match(JSON.stringify(first), /-0.8/); assert.match(JSON.stringify(first), /Learn French/); assert.doesNotMatch(JSON.stringify(first), /EXCLUDED|TEST_NARRATIVE_SENTINEL|Superseded interest/);
  assert(first.candidates.every(c => c.sources.every(s => s.kind === 'preference')));
  assert.doesNotMatch(JSON.stringify(first.candidates.map(c => c.sources)), /Brisbane|Bicycle|identity:name/);
  revision = "r2";
  assert.equal((await loadCandidateSnapshot(env, fetchFn)).candidates[0].profile_revision, "r2");
});

test("unreadable and foreign-owner fixtures remain explicit errors, and unsafe or duplicate selectors fail", async () => {
  const result = await loadCandidateSnapshot(env, async url => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/profiles")) return Response.json({ profile_ids: ["DT", "BROKEN", "FOREIGN"] });
    if (path.endsWith("/BROKEN")) return new Response("Internal secret", { status: 500 });
    return Response.json(profile(path.endsWith("/DT") ? "DT" : "OTHER"));
  });
  assert.equal(result.total_identities, 3); assert.equal(result.candidates.length, 1);
  assert.deepEqual(result.errors.map(e => e.identity_id), ["BROKEN", "FOREIGN"]);
  assert.doesNotMatch(JSON.stringify(result), /Internal secret/);
  for (const profile_ids of [["../DT"], ["DT", "DT"]]) await assert.rejects(loadCandidateSnapshot(env, async () => Response.json({ profile_ids })), { status: 502 });
  await assert.rejects(loadCandidateSnapshot({ ...env, WEBSITE_SITE_NAME: "hosted" }), { status: 503 });
  await assert.rejects(loadCandidateSnapshot({ ...env, QFF_IDENTITY_API_URL: "https://example.com" }), { status: 503 });
});


const plan = (definition = query.criteria) => ({ target: 'People who enjoy hiking', interpretation: 'Only the hiking preference is eligible.',
  conditions: [{ id: 'c1', label: 'Enjoys hiking', requirement: 'required', reason: 'Requested interest.', question: 'Do you enjoy hiking?', definition_quote: definition }],
  shared_required_ids: ['c1'], required_alternatives: [['c1']],
});
const known = (identity_id: string, positive = true) => ({ identity_id, known_conditions: [{ condition_id: 'c1', status: positive ? 'matched' : 'not_matched', explanation: 'Recorded preference.', evidence: [{ source_id: 's0', quote: positive ? 'Enjoys mountain hiking.' : 'Dislikes mountain hiking.' }] }], unknown_conditions: [] });
const snapshot = (...candidates: MatchingCandidate[]) => ({ candidates, total_identities: candidates.length, errors: [] });

test('one condition call retains categorical Research results, missing rows and unreadable identities', async () => {
  const negative = candidate('NO'); negative.sources[0].text = 'Dislikes mountain hiking.';
  let calls = 0;
  const result = await matchCandidates({ total_identities: 5, candidates: [candidate('YES'), negative, candidate('UNKNOWN'), candidate('MISSING')], errors: [{ identity_id: 'UNREADABLE', message: 'Cannot read' }] }, query, {
    async complete(_system, input) {
      calls++; assert.equal((input as { candidate_identities: unknown[] }).candidate_identities.length, 4);
      return { plan: plan(), assessments: [known('YES'), known('NO', false), { identity_id: 'UNKNOWN', known_conditions: [], unknown_conditions: ['c1'] }] };
    },
  });
  assert.equal(calls, 1); assert.equal(result.matches[0].identity_id, 'YES'); assert.equal(result.non_matches[0].identity_id, 'NO');
  assert.equal(result.insufficient_info[0].identity_id, 'UNKNOWN'); assert.equal(result.evaluated_identities, 3); assert.equal(result.complete, false);
  assert.deepEqual(result.errors.map(e => e.identity_id), ['UNREADABLE', 'MISSING']);
  assert.equal(result.plan, undefined); assert.equal(result.matches[0].evaluation, undefined);
});

test('Research derives decisions from the preference plan, not a categorical vote or attribute unknowns', async () => {
  const criteria = 'Find people who enjoy hiking and have one million dollars in their bank account. Both are required.';
  const c = candidate(); c.sources.push({ source_id: 'identity:balance', kind: 'identity', text: 'Has one million dollars.' });
  const result = await matchCandidates(snapshot(c), { criteria }, { async complete(_system, input) {
    assert.doesNotMatch(JSON.stringify(input), /Has one million dollars|identity:balance/);
    return { plan: plan('enjoy hiking'), assessments: [{ ...known('DT'), status: 'insufficient_info', unknowns: ['Bank account balance'] }] };
  } });
  assert.equal(result.complete, true); assert.equal(result.matches[0].identity_id, 'DT');
  assert.deepEqual(result.matches[0].unknowns, []); assert.doesNotMatch(result.matches[0].summary, /bank|balance/i);
});

test('Research required gates and positive evidence remain decisive without an optional percentage cutoff', async () => {
  const criteria = 'Enjoys hiking; preferably enjoys swimming.';
  const shared = plan('Enjoys hiking'); shared.conditions.push({ id: 'c2', label: 'Enjoys swimming', requirement: 'optional', reason: 'Preferred interest.', question: 'Do you enjoy swimming?', definition_quote: 'enjoys swimming' });
  const c = candidate(); c.sources.push({ source_id: 'preference:swimming', kind: 'preference', text: 'Dislikes swimming.' });
  const optional = { condition_id: 'c2', status: 'not_matched', explanation: 'Recorded dislike.', evidence: [{ source_id: 's1', quote: 'Dislikes swimming.' }] };
  const result = await matchCandidates(snapshot(c), { criteria }, { async complete() { const row = known('DT'); return { plan: shared, assessments: [{ ...row, known_conditions: [...row.known_conditions, optional] }] }; } });
  assert.equal(result.matches.length, 1); assert.equal(result.matches[0].evaluation, undefined);
  const unknown = await matchCandidates(snapshot(c), { criteria }, { async complete() { return { plan: shared, assessments: [{ identity_id: 'DT', known_conditions: [optional], unknown_conditions: ['c1'] }] }; } });
  assert.equal(unknown.matches.length, 0); assert.equal(unknown.insufficient_info.length, 1);
});

test('Research validates exact owned preference citations and server identity metadata', async () => {
  for (const evidence of [[], [{ source_id: 'foreign', quote: 'Enjoys mountain hiking.' }], [{ source_id: 's0', quote: 'Owns a Volkswagen' }], [{ source_id: 's0', text: 'Enjoys mountain hiking.' }], [{ source_id: 'identity:location', quote: 'Lives in Brisbane.' }]]) {
    const c = candidate(); c.sources.push({ source_id: 'identity:location', kind: 'identity', text: 'Lives in Brisbane.' });
    const row = known('DT');
    const result = await matchCandidates(snapshot(c), query, { async complete() { return { plan: plan(), assessments: [{ ...row, known_conditions: [{ ...row.known_conditions[0], evidence }] }] }; } });
    assert.equal(result.matches.length, 0); assert.equal(result.errors.length, 1);
  }
  const result = await matchCandidates(snapshot(candidate()), query, { async complete() { return { plan: plan(), assessments: [{ ...known('DT'), display_name: 'Invented', profile_revision: 'Invented' }] }; } });
  assert.equal(result.matches[0].display_name, 'Synthetic DT'); assert.equal(result.matches[0].profile_revision, 'r1');
});

test('foreign and duplicate identities reject the batch; a bad citation affects only its owner', async () => {
  const data = snapshot(candidate('AA'), candidate('BB'));
  for (const assessments of [[known('AA'), known('OTHER')], [known('AA'), known('AA')]]) {
    const result = await matchCandidates(data, query, { async complete() { return { plan: plan(), assessments }; } });
    assert.equal(result.errors.length, 2); assert.equal(result.matches.length, 0);
  }
  data.candidates[1].sources[0].text = 'Dislikes mountain hiking.';
  const result = await matchCandidates(data, query, { async complete() { return { plan: plan(), assessments: [known('AA'), known('BB')] }; } });
  assert.equal(result.matches.length, 1); assert.equal(result.errors[0].identity_id, 'BB');
});

test('Research attribute-only and empty searches never create matches', async () => {
  const result = await matchCandidates(snapshot(candidate()), { criteria: 'Who lives in Brisbane?' }, { async complete() { return { plan: { target: 'Residents', interpretation: 'Residence is excluded.', conditions: [], shared_required_ids: [], required_alternatives: [] }, assessments: [] }; } });
  assert.equal(result.matches.length, 0); assert.equal(result.insufficient_info.length, 1); assert.equal(result.complete, true);
  const empty = await matchCandidates(snapshot(), query, { async complete() { throw Error('Unexpected call'); } });
  assert.equal(empty.complete, true);
  for (const value of [null, {}, { criteria: ' ' }, { criteria: 'x'.repeat(6001) }]) assert.throws(() => parseMatchingRequest(value), { status: 400 });
});

test('provider failure does not retry or leak secrets; every identity remains an error', async () => {
  const settings = { MATCHER_AI_MODE: 'live', MATCHER_LLM_BASE_URL: 'http://127.0.0.1:1234/v1', MATCHER_LLM_MODEL: 'synthetic', MATCHER_LLM_API_KEY: 'test-secret' };
  for (const [status, reason] of [[429, /rate or quota/], [401, /rejected access/], [503, /temporarily unavailable/]] as const) {
    let calls = 0;
    const provider = matchingProvider(settings, async () => { calls++; return new Response('PRIVATE_PROVIDER_PAYLOAD', { status }); });
    const result = await matchCandidates(snapshot(candidate('AA'), candidate('BB')), query, provider);
    assert.equal(calls, 1); assert.equal(result.errors.length, 2); assert.match(result.errors[0].message, reason); assert.doesNotMatch(JSON.stringify(result), /PRIVATE_PROVIDER_PAYLOAD|test-secret/);
  }
});
