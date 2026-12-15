/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
// Real function host → synthetic HTTP repository/provider. No identity files or paid AI calls.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const reads = [], evaluated = [];
let aiCalls=0, embeddingCalls=0, indexCalls=0;
const ids = ["YES", "NO", "UNKNOWN", "UNREADABLE"];
const fixture = id => ({ profile_revision: "synthetic-r1", profile: {
  identity: { identity_id: id, name: `Synthetic ${id}` },
  properties: { identity_id: id, preferences: id === "UNKNOWN" ? [] : [{ preference_id: "hiking", keyword: "Hiking", definition: id === "YES" ? "Enjoys hiking." : "Dislikes hiking.", kind: "interest", personas: [{ persona: "", affinity: id === "YES" ? 0.8 : -0.8 }] }] },
  relations: { identity_id: id, relations: [] },
} });
const mock = createServer(async (req, res) => {
  const json = (data, status = 200) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
  try {
    if (req.method === "GET") {
      reads.push(req.url);
      if (req.url === "/api/v1/profiles") return json({ profile_ids: ids });
      const url = new URL(req.url, "http://localhost");
      assert.equal(url.searchParams.get("scope"), "matching");
      const id = url.pathname.split("/").at(-1);
      return id === "UNREADABLE" ? json({ error: "synthetic failure" }, 503) : json(fixture(id));
    }
    if(req.url === '/v1/embeddings') {
      embeddingCalls++;let raw='';for await(const chunk of req)raw+=chunk;
      assert.equal(JSON.parse(raw).input.length,1);
      return json({data:[{index:0,embedding:[1,0]}]});
    }
    if(req.url === '/api/v1/index/search') {
      indexCalls++;for await(const chunk of req) {}
      return json({identities:[{identity_id:'NO',distance:0.1,source_ids:['preference:hiking']},{identity_id:'YES',distance:0.2,source_ids:['preference:hiking']}]});
    }
    assert.equal(req.url, "/v1/chat/completions"); aiCalls++;
    let raw = ""; for await (const chunk of req) raw += chunk;
    const request = JSON.parse(raw), input = JSON.parse(request.messages[1].content);
    const result={plan:{target:'People who enjoy hiking',interpretation:'Hiking preference only.',conditions:[{id:'c1',label:'Enjoys hiking',requirement:'required',definition_quote:'enjoy hiking',reason:'Requested interest.',question:'Do you enjoy hiking?'}],shared_required_ids:['c1'],required_alternatives:[['c1']]},assessments:input.candidate_identities.map(({identity_id:id})=>{
      evaluated.push(id);
      return id === 'UNKNOWN' ? {identity_id:id,known_conditions:[],unknown_conditions:['c1']}
        : {identity_id:id,known_conditions:[{condition_id:'c1',status:id==='YES'?'matched':'not_matched',explanation:'Recorded preference.',evidence:[{source_id:'s0',quote:id==='YES'?'Enjoys hiking.':'Dislikes hiking.'}]}],unknown_conditions:[]};
    })};
    return json({ usage: { prompt_tokens: 123, completion_tokens: 45, total_tokens: 168 }, choices: [{ finish_reason: "stop", message: { content: JSON.stringify(result) } }] });
  } catch { json({ error: "Synthetic provider rejected the request." }, 500); }
});
await new Promise(resolve => mock.listen(0, "127.0.0.1", resolve));
const endpoint = `http://127.0.0.1:${mock.address().port}`;
const server = spawn("func", ["start", "--address", "127.0.0.1", "--port", "17192"], {
  cwd: dirname(fileURLToPath(import.meta.url)), detached: true,
  env: { ...process.env, FUNCTIONS_WORKER_RUNTIME: "node", QFF_FIXTURE_MODE: "1", QFF_IDENTITY_API_URL: endpoint, QFF_REPOSITORY_API_URL:endpoint, EMBEDDING_BASE_URL:`${endpoint}/v1`, EMBEDDING_MODEL:"synthetic", EMBEDDING_DIMENSIONS:"2", EMBEDDING_API_KEY:"", AzureWebJobsStorage: "UseDevelopmentStorage=true",
    MATCHER_AI_MODE: "live", MATCHER_LLM_BASE_URL: `${endpoint}/v1`, MATCHER_LLM_MODEL: "synthetic", MATCHER_LLM_API_KEY: "", MATCHER_LLM_TIMEOUT_MS: "10000" },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
for (const stream of [server.stdout, server.stderr]) stream.on("data", chunk => { logs = (logs + chunk).slice(-5000); });
try {
  let ready = false;
  for (let i = 0; i < 120; i++) {
    if (server.exitCode !== null) throw new Error(logs);
    try { ready = (await fetch("http://127.0.0.1:17192/api/v1/health")).ok; } catch {}
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert(ready, logs);
  const response = await fetch("http://127.0.0.1:17192/api/v1/matches", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ criteria: "Find people who enjoy hiking" }) });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.total_identities, 4); assert.equal(result.evaluated_identities, 3); assert.equal(result.complete, false);
  assert.deepEqual(result.matches.map(x => x.identity_id), ["YES"]);
  assert.deepEqual(result.non_matches.map(x => x.identity_id), ["NO"]);
  assert.deepEqual(result.insufficient_info.map(x => x.identity_id), ["UNKNOWN"]);
  assert.deepEqual(result.errors.map(x => x.identity_id), ["UNREADABLE"]);
  assert.equal(aiCalls,1); assert.equal(embeddingCalls,1); assert.equal(indexCalls,1);
  assert.equal(result.metrics.prompt_tokens, 123); assert.equal(result.metrics.completion_tokens, 45); assert.equal(result.metrics.total_tokens, 168);
  assert.equal(reads.length, 5); assert.deepEqual(evaluated.sort(), ["NO", "UNKNOWN", "YES"]);
  const invalid = await fetch("http://127.0.0.1:17192/api/v1/matches", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ criteria: " " }) });
  assert.equal(invalid.status, 400);
  console.log("PASS: Matcher HTTP API → all synthetic fixtures → one query embedding → semantic ranking → one AI call → source-validated matches, non-matches, unknowns and explicit read failures.");
} finally {
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
  mock.closeAllConnections(); await new Promise(resolve => mock.close(resolve));
}
