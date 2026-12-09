/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMatchingRequest, type MatchingCandidate } from "./contracts.ts";
import { loadCandidateSnapshot } from "./identity-source.ts";
import { validateAssessment, matchCandidates } from "./matching.ts";
import { matchingProvider } from "./provider.ts";

const env = { QFF_FIXTURE_MODE: "1" };
const profile = (id: string, revision = "r1") => ({ profile_revision: revision, profile: {
  identity: { identity_id: id, name: `Synthetic ${id}`, location: "Brisbane", details: [{ label: "Transport", value: "Bicycle" }] },
  properties: { identity_id: id, preferences: [
    { preference_id: "p1", keyword: "Hiking", definition: "Dislikes difficult trails.", kind: "boundary", personas: [{ persona: "", affinity: -0.8 }] },
    { preference_id: "p2", keyword: "Old", definition: "Superseded interest", kind: "interest", personas: [], superseded_by: "p1" },
  ] }, relations: { identity_id: id, relations: [] }, personas: { scripted: "TEST_NARRATIVE_SENTINEL" },
} });
const candidate = (id = "DT"): MatchingCandidate => ({ identity_id: id, display_name: `Synthetic ${id}`, profile_revision: "r1", sources: [{ source_id: "preference:p1", kind: "preference", text: "Enjoys mountain hiking." }] });
const query = parseMatchingRequest({ criteria: "Find people who enjoy hiking" });
const answer = { status: "match", summary: "They enjoy mountain hiking.", evidence: [{ source_id: "preference:p1", quote: "Enjoys mountain hiking." }], unknowns: [] };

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
  assert.match(JSON.stringify(first), /-0.8/); assert.doesNotMatch(JSON.stringify(first), /TEST_NARRATIVE_SENTINEL|Superseded interest/);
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


test('one call assesses all identities; missing or invalid rows remain failures', async () => {
  const negative = candidate('NO'); negative.sources[0].text = 'Dislikes mountain hiking.';
  let calls = 0;
  const result = await matchCandidates({ total_identities: 5, candidates: [candidate('YES'), negative, candidate('UNKNOWN'), candidate('MISSING')], errors: [{identity_id:'UNREADABLE',message:'Cannot read'}] }, query, {
    async complete(_system,input) {
      calls++; assert.equal((input as {identities:unknown[]}).identities.length,4);
      return {assessments:[
        {...answer,identity_id:'YES'},
        {identity_id:'NO',status:'no_match',summary:'Dislikes hiking.',evidence:[{source_id:'preference:p1',quote:'Dislikes mountain hiking.'}],unknowns:[]},
        {identity_id:'UNKNOWN',status:'insufficient_info',summary:'Not recorded.',evidence:[],unknowns:['Hiking preference']},
      ]};
    }
  });
  assert.equal(calls,1); assert.equal(result.matches[0].identity_id,'YES'); assert.equal(result.non_matches[0].identity_id,'NO');
  assert.equal(result.insufficient_info[0].identity_id,'UNKNOWN'); assert.equal(result.evaluated_identities,3); assert.equal(result.complete,false);
  assert.deepEqual(result.errors.map(e=>e.identity_id),['UNREADABLE','MISSING']);
});

test('validation uses only the owning identity sources and server metadata, without a review call', () => {
  for(const bad of [
    {...answer,identity_id:'OTHER'},
    {...answer,identity_id:'DT',evidence:[]},
    {...answer,identity_id:'DT',evidence:[{source_id:'foreign',quote:'Enjoys mountain hiking.'}]},
    {...answer,identity_id:'DT',evidence:[{source_id:'preference:p1',quote:'Owns a Volkswagen'}]},
    {...answer,identity_id:'DT',evidence:[{source_id:'preference:p1',text:'Enjoys mountain hiking.'}]},
  ]) assert.throws(()=>validateAssessment(candidate(),bad),{status:502});
  const row=validateAssessment(candidate(),{...answer,identity_id:'DT',display_name:'Invented',profile_revision:'Invented'});
  assert.equal(row.display_name,'Synthetic DT');assert.equal(row.profile_revision,'r1');
  const minimal = candidate(); minimal.sources = [{source_id:'identity:name',kind:'identity',text:'name: Synthetic DT'}];
  assert.equal(validateAssessment(minimal,{identity_id:'DT',status:'insufficient_info',summary:'Hiking preference is not recorded.',evidence:[],unknowns:['Hiking preference']}).status,'insufficient_info');
});

test('foreign or duplicate identity rows reject the batch; one corrupt citation affects only its owner', async () => {
  const snapshot={total_identities:2,candidates:[candidate('AA'),candidate('BB')],errors:[]};
  for(const assessments of [
    [{...answer,identity_id:'AA'},{...answer,identity_id:'OTHER'}],
    [{...answer,identity_id:'AA'},{...answer,identity_id:'AA'}],
  ]) {
    let calls=0;
    const result=await matchCandidates(snapshot,query,{async complete(){calls++;return {assessments};}});
    assert.equal(calls,1);assert.equal(result.errors.length,2);assert.equal(result.matches.length,0);
  }
  snapshot.candidates[1].sources[0].text='Dislikes hiking.';
  const result=await matchCandidates(snapshot,query,{async complete(){return {assessments:[{...answer,identity_id:'AA'},{...answer,identity_id:'BB'}]};}});
  assert.equal(result.matches.length,1);assert.equal(result.errors[0].identity_id,'BB');
});

test('empty repository makes no AI calls; criteria limits remain', async () => {
  const result=await matchCandidates({total_identities:0,candidates:[],errors:[]},query,{async complete(){throw Error('Unexpected call');}});
  assert.equal(result.complete,true);
  for(const value of [null,{}, {criteria:' '},{criteria:'x'.repeat(6001)}])assert.throws(()=>parseMatchingRequest(value),{status:400});
});

test('provider failure does not retry or leak secrets; every identity remains an explicit error', async () => {
  const settings={MATCHER_AI_MODE:'live',MATCHER_LLM_BASE_URL:'http://127.0.0.1:1234/v1',MATCHER_LLM_MODEL:'synthetic',MATCHER_LLM_API_KEY:'test-secret'};
  for(const [status,reason] of [[429,/rate or quota/],[401,/rejected access/],[503,/temporarily unavailable/]] as const){
    let calls=0;
    const provider=matchingProvider(settings,async(_url,options)=>{
      calls++;assert.equal((options?.headers as Record<string,string>).Authorization,'Bearer test-secret');
      return new Response('PRIVATE_PROVIDER_PAYLOAD',{status});
    });
    const result=await matchCandidates({total_identities:2,candidates:[candidate('AA'),candidate('BB')],errors:[]},query,provider);
    assert.equal(calls,1);assert.equal(result.errors.length,2);assert.match(result.errors[0].message,reason);assert.doesNotMatch(JSON.stringify(result),/PRIVATE_PROVIDER_PAYLOAD|test-secret/);
  }
});
