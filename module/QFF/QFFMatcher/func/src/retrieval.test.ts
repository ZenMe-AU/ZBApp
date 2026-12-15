import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankCandidates } from './retrieval.ts';
import type { CandidateSnapshot } from './contracts.ts';

test('one query embedding ranks all fixtures and their own sources without dropping stale, unindexed or contradictory records', async () => {
  const snapshot: CandidateSnapshot = { total_identities: 3, errors: [], candidates: ['AA','BB','NEW'].map(identity_id => ({ identity_id, display_name: identity_id, profile_revision: 'live', sources: [
    {source_id:'identity:name',kind:'identity',text:identity_id},
    {source_id:'preference:p1',kind:'preference',text:identity_id==='BB'?'Dislikes golf.':'Likes golf.'},
    {source_id:'relation:0',kind:'relation',text:'Not indexed but still live evidence.'},
  ] })) };
  let calls=0;
  const embedder={model:{name:'test',version:'1',dimensions:2},async embed(texts:string[]){calls++;assert.deepEqual(texts,['golf']);return [[1,0]];}};
  const fetchFn: typeof fetch=async (url,options)=>{
    assert.equal(new URL(String(url)).pathname,'/api/v1/index/search');
    assert.deepEqual(JSON.parse(options?.body as string),{model:embedder.model,vector:[1,0],source_type:'preference'});
    return Response.json({identities:[{identity_id:'AA',distance:0,source_ids:['preference:excluded','preference:p1']},{identity_id:'BB',distance:0.1,source_ids:['preference:p1','identity:name']},{identity_id:'REMOVED',distance:0,source_ids:['identity:name']}]});
  };
  const result=await rankCandidates(snapshot,'golf',{},fetchFn,embedder);
  assert.equal(calls,1);assert.deepEqual(result.candidates.map(c=>c.identity_id),['BB','AA','NEW']);
  assert.equal(result.candidates[0].sources[0].text,'Dislikes golf.');
  for(const candidate of result.candidates)assert.equal(candidate.sources.length,3);
  assert.equal(snapshot.candidates[0].identity_id,'AA');
  assert.equal((await rankCandidates(snapshot,'golf',{},async()=>Response.json({identities:[]}),embedder)).candidates.length,3);
  await assert.rejects(rankCandidates(snapshot,'golf',{},async()=>new Response('SECRET',{status:500}),embedder), /Semantic search is unavailable/);
  await assert.rejects(rankCandidates(snapshot,'golf',{QFF_REPOSITORY_API_URL:'https://example.com'},fetchFn,embedder), /Semantic search is unavailable/);
});
