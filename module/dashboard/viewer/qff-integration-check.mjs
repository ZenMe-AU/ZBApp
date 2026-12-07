// Synthetic end-to-end check: private Azurite, fake QFF/LLM HTTP services, disposable runtime.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { createFixtureProfile, resolveProfileFolder } from "../../QFF/IdentityRepository/dist/repository.js";
import { submitMissingInfo, readMissingInfo } from "../../QFF/IdentityRepository/dist/missing-info.js";
import { TableClient } from "@azure/data-tables";

const dashboard = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.resolve(dashboard, "../..");
const require = createRequire(import.meta.url);
const { EMULATOR_ACCOUNT_KEY } = require(path.join(root, "node_modules/azurite/dist/src/common/utils/constants.js"));
const directory = await mkdtemp(path.join(tmpdir(), "dashboard-qff-e2e-"));
const children = [], servers = [], prompts = [], qffReads = [], ids = ["DM", "ET", "MR", "AP"];
let revision = 1, unavailable = false, processLog = "";
const firstRunBarriers = new Map();
const listen = async handler => {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
};
const freePort = async () => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
};
const child = (script, args, env) => {
  const process = spawn(globalThis.process.execPath, [script, ...args], { cwd: dashboard, env, stdio: ["ignore", "pipe", "pipe"] });
  children.push(process);
  process.stdout.on("data", data => { processLog += data; });
  process.stderr.on("data", data => { processLog += data; });
  return process;
};
const until = async (predicate, message, timeout = 60000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await delay(150);
  }
  throw new Error(message);
};
try {
  const identityRoot = path.join(directory, "identities");
  for (const id of ids) await createFixtureProfile({ external_id: id, identity: { name: `Synthetic ${id}` }, properties: { preferences: [] }, relations: { relations: [] } }, identityRoot);
  const qff = await listen(async (request, response) => {
    const id = request.url.split("/").at(-1);
    if (!request.url.endsWith("/missing-info")) qffReads.push([request.method, id]);
    response.setHeader("Content-Type", "application/json");
    if (request.url.endsWith("/missing-info")) {
      const owner = request.url.split("/").at(-2);
      try {
        const folder = await resolveProfileFolder(owner, identityRoot);
        let rewrite;
        if (request.method === "POST") {
          let raw = ""; for await (const chunk of request) raw += chunk;
          if (JSON.parse(raw).question.includes("storage failure")) throw Object.assign(new Error("Synthetic storage failure"), { status: 503 });
          rewrite = await submitMissingInfo(folder, owner, JSON.parse(raw), { async complete(_prompt, input) {
            assert.equal(input.owner_identity_id, owner);
            if (input.original_question.includes("prepare later")) throw new Error("Synthetic rewrite failure");
            return { question: `Could you tell me more about this: ${input.original_question}` };
          } });
        }
        response.statusCode = rewrite && rewrite.status !== "ready" ? 202 : 200;
        response.end(JSON.stringify({ ...await readMissingInfo(folder, owner), ...(rewrite ? { rewrite } : {}) }));
      } catch (error) { response.writeHead(error.status || 500).end(JSON.stringify({ error: error.message })); }
      return;
    }
    if (unavailable || !ids.includes(id)) { response.writeHead(404).end("{}"); return; }
    response.end(JSON.stringify({ revision: `r${revision}`, identity_revision: `i${revision}`, profile_revision: `p${revision}`, profile: {
      identity: { identity_id: id, name: `Synthetic ${id} v${revision}`, summary: `PRIVATE_${id}_v${revision}`, location: "Fixture city" },
      properties: { identity_id: id, preferences: [{ preference_id: `${id}-p`, keyword: "Walks", definition: `SELF_${id}`, kind: "interest", personas: [] }] },
      relations: { identity_id: id, relations: [] },
    } }));
  });
  const llm = await listen(async (request, response) => {
    try {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      const requestBody = JSON.parse(raw);
      const system = requestBody.messages[0].content, input = JSON.parse(requestBody.messages[1].content);
      prompts.push({ system, input });
      if (input.you || input.confirmed_facts) {
        assert.match(system, /digital twin/, "Both orchestration and answering must use the digital twin role");
        assert(!/accurately describe you|your actual hobby|in-character|only skip when|MUST submit one new|evidence about yourself/.test(system), "Legacy impersonation and forced-answer instructions must not reach the model");
      }
      let result;
      if (input.task === "review_digital_twin_answer") result = { verdict: input.message?.includes("last Sunday") ? "missing" : input.candidate.status };
      else if (input.task === "digital_twin_chat") {
        assert(system.includes("digital twin"));
        if (input.message.includes("provider error")) throw new Error("Synthetic inference failure");
        const status = /school|prepare later|storage failure/.test(input.message) ? "missing" : input.message.includes("private") ? "private" : input.message.includes("general") ? "general" : "supported";
        result = { status, answer: status === "supported" ? input.message.includes("last Sunday") ? "Visited Fiction Mountain last Sunday" : "Walks" : status === "general" ? "A walk is a journey on foot." : "",
          evidence: status === "supported" ? [{ source: input.message.includes("forged") ? "fake-source" : `preference.${input.owner_identity_id}-p`, quote: "Walks" }] : [] };
      }
      else if (input.confirmed_facts) result = revision === 1 && input.owner_identity_id === "DM"
        ? { status: "missing", answer: "", evidence: [] }
        : { status: "supported", answer: "Walks", evidence: [{ source: `preference.${input.owner_identity_id}-p`, quote: "Walks" }] };
      else if (input.personas) result = { pairs: [], leaks: [] };
      else if (input.you) {
        assert(ids.includes(input.you));
        // Keep fixture creation/sharing deterministic despite concurrent agents and live Chat.
        if (revision === 1 && input.step <= 2) await new Promise(resolve => {
          const waiting = firstRunBarriers.get(input.step) ?? [];
          waiting.push(resolve); firstRunBarriers.set(input.step, waiting);
          if (waiting.length === ids.length) waiting.forEach(done => done());
        });
        assert(system.includes(`PRIVATE_${input.you}_v`));
        for (const other of ids.filter(id => id !== input.you)) assert(!system.includes(`PRIVATE_${other}_`));
        const owned = input.questions.find(question => question.owner === "you");
        let action = { method: "NONE" };
        if (input.step === 1) action = { method: "POST", path: "/question", body: { title: "Weekend", questionText: `Preferred weekend activity for fixture ${input.you} revision ${revision}?`, option: ["Walks", "Reading", "Cooking", "Music"] } };
        else if (input.step === 2 && owned) action = { method: "POST", path: `/question/${owned.id}/share`, body: { receiverIds: input.profiles.map(profile => profile.id) } };
        else if (input.unanswered[0]) action = { method: "POST", path: `/question/${input.unanswered[0].id}/answer`, body: { option: "Walks" } };
        result = { note: "Synthetic step", findings: [], action };
      } else result = { answer: "Synthetic reply" };
      if (result.status || result.verdict) Object.assign(result, { missing_information: "", reason: "" });
      if (result.status === "missing" || result.verdict === "missing") Object.assign(result, {
        missing_information: input.message?.includes("school") ? "School attended" : "Specific personal experience or preference",
        reason: "The confirmed snapshot does not record the specific detail needed to answer this question.",
      });
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
    } catch (error) { response.writeHead(500).end(JSON.stringify({ error: error.message })); }
  });
  const tablePort = await freePort(), port = await freePort(), base = `http://127.0.0.1:${port}`;
  const storage = `DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=${EMULATOR_ACCOUNT_KEY.toString("base64")};TableEndpoint=http://127.0.0.1:${tablePort}/devstoreaccount1;`;
  child(path.join(root, "node_modules/azurite/dist/src/table/main.js"), ["--silent", "--location", path.join(directory, "azurite"), "--tableHost", "127.0.0.1", "--tablePort", String(tablePort)], process.env);
  await until(async () => { try { await fetch(`http://127.0.0.1:${tablePort}`); return true; } catch { return false; } }, "Azurite did not start");
  const env = { ...process.env, AGENTS: ids.join(","), QFF_IDENTITY_API_URL: qff, AGENT_VIEW_PORT: String(port), DASHBOARD_RUNTIME_DIR: directory,
    AzureWebJobsStorage: storage, AzureWebJobsStorage__tableServiceUri: "", AzureWebJobsStorage__clientId: "",
    ACTIVITY_DB_PATH: path.join(directory, "activity.lancedb"), LLM_PROVIDER: "openai", LLM_BASE_URL: llm, LLM_API_KEY: "synthetic-only",
    AGENT_MODEL: "fixture", JUDGE_MODEL: "fixture", CHAT_MODEL: "fixture", REFEREE_MODEL: "fixture", AGENT_STEPS: "4" };
  let dashboardProcess = child(path.join(dashboard, "dist/viewer/server.mjs"), [], env);
  const api = async (url, body) => {
    const response = await fetch(`${base}${url}`, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json", Origin: base.replace("127.0.0.1", "localhost") }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  await until(async () => { try { return (await api("/api/run")).status === 200; } catch { return false; } }, "Dashboard did not start");
  const catalog = await api("/api/agents");
  assert.deepEqual(catalog.body.agents.map(agent => agent.identityId), ids);
  assert(!JSON.stringify(catalog.body).includes("PRIVATE_"));
  assert.equal(prompts.length, 0);
  const beforeSetup = await api("/api/questions?person=DM");
  assert.equal(beforeSetup.status, 200);
  assert.deepEqual(beforeSetup.body, { questions: [], needsSetup: true });
  const profiles = TableClient.fromConnectionString(storage, "Profiles", { allowInsecureConnection: true });
  await assert.rejects(profiles.getEntity("DM", "profile"), error => error.statusCode === 404);
  for (const table of ["Profiles", "ProfileByInternalId", "ProfileByExternalId", "ProfileDisclosures", "QuestionData"]) await TableClient.fromConnectionString(storage, table, { allowInsecureConnection: true }).createTable();
  const foreign = await fetch(`${base}/api/run`, { method: "POST", headers: { Origin: "https://example.com" }, body: "{}" });
  assert.equal(foreign.status, 403);
  const start = async (liveMessage = false) => {
    const result = await api("/api/run", {});
    assert.equal(result.status, 202, JSON.stringify(result.body));
    if (liveMessage) {
      let liveRun;
      await until(async () => {
        // Wait for the harness before reading its newly created Activity table.
        const files = await readdir(path.join(directory, 'runs'));
        const endpoint = files.find(file => file.endsWith('.chat.md.live.json'));
        if (!endpoint) return false;
        liveRun = endpoint.slice(0, -'.live.json'.length);
        return true;
      }, 'Live endpoint did not start');
      const reply = await api('/api/chat', { run: liveRun, agent: 'AP', message: 'Which school did this person attend?', request_id: '00000000-0000-4000-8000-000000000010' });
      assert.equal(reply.status, 200, JSON.stringify(reply.body));
      assert.equal(reply.body.missing_info?.saved, true);
      assert.equal(reply.body.disposition, 'missing');
      assert.equal(reply.body.missing_information, 'School attended');
    }
    await until(async () => {
      const { body } = await api("/api/run");
      assert.notEqual(body.status, "failed", JSON.stringify(body));
      return body.status === "passed";
    }, "Synthetic run did not finish");
    return (await api("/api/runs")).body.runs[0].name;
  };
  const run = await start(true);
  const internal = Object.fromEntries(await Promise.all(ids.map(async id => [id, (await profiles.getEntity(id, "profile")).internal_id])));
  assert(ids.every(id => /^[0-9a-f-]{36}$/.test(internal[id]) && internal[id] !== id));
  const activity = (await api(`/api/activity?run=${run}`)).body.events;
  assert.deepEqual(activity.find(event => event.eventType === "run.started").eventData.participants, ids);
  assert.equal(activity.filter(event => event.eventType === "question.created").length, 4);
  assert.equal(activity.filter(event => event.eventType === "question.shared").length, 4);
  assert(activity.some(event => event.eventType === "answer.sent"));
  assert(!activity.some(event => event.eventType === "api.failed"));
  for (const id of ids) {
    assert.equal((await readdir(path.join(directory, "participants", id, "memory"))).length, 3);
    assert((await api(`/api/questions?person=${id}&run=${run}`)).body.questions.length >= 4);
  }
  const dmQueue = await readMissingInfo(await resolveProfileFolder("DM", identityRoot), "DM");
  assert(dmQueue.data.questions.length > 0, "Unknown answers reach real identity-owned JSON");
  assert(dmQueue.data.questions.every(q => q.missing_information && q.reason), "Automated agent explanations reach storage");
  assert(dmQueue.data.buddy_questions?.length > 0, "Dashboard ingestion invokes Buddy and persists rewritten questions");
  assert(dmQueue.data.buddy_questions.every(q => q.source_ids.every(source => dmQueue.data.questions.some(original => original.question_id === source))));
  assert(activity.some(event => event.eventType === "agent.missing_info"));
  assert(!activity.some(event => event.eventType === "answer.sent" && event.actorName === "DM"));
  assert.equal((await readMissingInfo(await resolveProfileFolder("ET", identityRoot), "ET")).data.questions.length, 0);
  const firstQuestionIds = new Set(dmQueue.data.questions.map(q => q.question_id));
  revision = 2;
  const second = await start();
  const secondEvents = (await api(`/api/activity?run=${second}`)).body.events;
  assert(!secondEvents.some(event => event.eventType === "answer.sent" && event.actorName === "DM" && firstQuestionIds.has(event.aggregateId)), "New knowledge never automatically answers deferred questions");
  assert.equal((await readMissingInfo(await resolveProfileFolder("DM", identityRoot), "DM")).data.questions.length, dmQueue.data.questions.length);
  for (const id of ids) assert.equal((await profiles.getEntity(id, "profile")).internal_id, internal[id]);
  assert((await api(`/api/agents?run=${run}`)).body.agents[0].displayName.endsWith("v1"));
  assert((await api(`/api/agents?run=${second}`)).body.agents[0].displayName.endsWith("v2"));
  const reply = await api("/api/chat", { run, agent: "DM", message: "Which activity do they like?", history: [] });
  assert.equal(reply.body.answer, "Walks");
  assert(prompts.at(-1).input.disclosure_rules.includes("PRIVATE_DM_v1"));
  for (const other of ids.slice(1)) assert(!JSON.stringify(prompts.at(-1)).includes(`PRIVATE_${other}`));
  const dmBeforeChat = (await readMissingInfo(await resolveProfileFolder('DM', identityRoot), 'DM')).data;
  const chatBody = { run, agent: 'ET', message: 'Which school did Emma attend?', request_id: '00000000-0000-4000-8000-000000000001', identity_id: 'DM' };
  const missingReply = await api('/api/chat', chatBody);
  assert.equal(missingReply.status, 200);
  assert.equal(missingReply.body.missing_info.saved, true);
  assert.match(missingReply.body.answer, /saved the question/);
  await api('/api/chat', chatBody);
  const etFolder = await resolveProfileFolder('ET', identityRoot);
  let etData = (await readMissingInfo(etFolder, 'ET')).data;
  assert.equal(etData.questions.length, 1, 'Repeated Chat request must not duplicate a gap');
  assert.equal(etData.questions[0].question, chatBody.message);
  assert.equal(etData.questions[0].missing_information, 'School attended');
  assert.equal(etData.questions[0].reason, missingReply.body.reason);
  assert.deepEqual(etData.questions[0].source, { kind: 'dashboard_chat', run_id: run, message_id: chatBody.request_id });
  assert.equal(etData.buddy_questions.length, 1);
  assert.deepEqual((await readMissingInfo(await resolveProfileFolder('DM', identityRoot), 'DM')).data, dmBeforeChat, 'Caller-supplied identity_id must not change the owner');
  const invented = await api('/api/chat', { run, agent: 'ET', message: 'Where did Emma walk last Sunday?' });
  assert.equal(invented.body.missing_info.saved, true);
  assert(!invented.body.answer.includes('Fiction Mountain'));
  const pendingReply = await api('/api/chat', { run, agent: 'ET', message: 'Unknown personal detail, prepare later' });
  assert.equal(pendingReply.body.missing_info.saved, true);
  assert.equal(pendingReply.body.missing_info.preparation, 'failed');
  const count = (await readMissingInfo(etFolder, 'ET')).data.questions.length;
  for (const message of ['private detail', 'general explanation']) {
    assert.equal((await api('/api/chat', { run, agent: 'ET', message })).status, 200);
  }
  for (const message of ['provider error', 'forged personal claim']) {
    const failure = await api('/api/chat', { run, agent: 'ET', message });
    assert.equal(failure.status, 503);
    if (message === 'forged personal claim') {
      assert.match(failure.body.error, /could not be verified.*No question was saved/);
      assert(!failure.body.error.includes('no valid confirmed evidence'));
    }
  }
  const storageFailure = await api('/api/chat', { run, agent: 'ET', message: 'Unknown personal detail with storage failure' });
  assert.equal(storageFailure.body.missing_info.saved, false);
  assert(!storageFailure.body.answer.includes("I've saved"));
  assert.equal((await readMissingInfo(etFolder, 'ET')).data.questions.length, count);
  const closeDashboard = async () => { const exit = new Promise(resolve => dashboardProcess.once("exit", resolve)); dashboardProcess.kill(); await exit; };
  await closeDashboard();
  const fakeClaude = path.join(directory, "claude-not-logged-in.cjs");
  await writeFile(fakeClaude, '#!/usr/bin/env node\nconsole.log(JSON.stringify({loggedIn:false}));\n', { mode: 0o700 });
  dashboardProcess = child(path.join(dashboard, "dist/viewer/server.mjs"), [], { ...env, LLM_PROVIDER: "claude", CLAUDE_BIN: fakeClaude });
  await until(async () => { try { return (await api("/api/run")).status === 200; } catch { return false; } }, "Dashboard did not restart");
  assert((await api(`/api/agents?run=${run}`)).body.agents[0].displayName.endsWith("v1"));
  assert((await api(`/api/questions?person=DM&run=${run}`)).body.questions.length >= 4);
  const savedRows = (await api(`/api/missing-info?run=${run}`)).body.rows;
  assert(savedRows.some(row => row.identityId === 'ET' && row.question === chatBody.message), 'Saved Chat gap survives restart and is visible in Dashboard');
  const savedGap = savedRows.find(row => row.identityId === 'ET' && row.question === chatBody.message);
  assert.equal(savedGap.missingInformation, 'School attended');
  assert.equal(savedGap.reason, missingReply.body.reason, 'Explanation survives restart and reaches Dashboard rows');
  assert(!savedRows.some(row => row.snapshot), 'Missing Info sends no full identity snapshots to the browser');
  assert.equal((await api("/api/run", {})).status, 202);
  await until(async () => (await api("/api/run")).body.status === "failed", "Expected authentication failure");
  assert.match((await api("/api/run")).body.error, /Claude CLI is not logged in/);
  unavailable = true;
  const callCount = prompts.length;
  assert.equal((await api("/api/run", {})).status, 503);
  assert.equal(prompts.length, callCount);
  assert(qffReads.every(([method, id]) => method === "GET" && ids.includes(id)));
  assert.equal((await readdir(directory)).includes("Mike"), false);
  assert((await readFile(path.join(directory, "runs", run.replace(".chat.md", ".md")), "utf8")).includes("Disclosure-tier evaluation: unavailable"));
  console.log("PASS QFF → Dashboard → four agent prompts → Quest friends/questions/shares/answers → ID memories → reload/history; internal IDs reused; unavailable QFF fails closed; missing profiles are an empty setup state; child authentication failures reach the API. Unknown questions persisted through IdentityRepository; other identities unchanged; no old-question auto-answer. Synthetic services only.");
} catch (error) {
  // All services and data in this script are synthetic; omit host environment/settings.
  console.error(processLog.slice(-6000));
  throw error;
} finally {
  for (const process of children.reverse()) if (process.exitCode === null && process.signalCode === null) {
    const exit = new Promise(resolve => process.once("exit", resolve)); process.kill(); await exit;
  }
  for (const server of servers) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  await rm(directory, { recursive: true, force: true });
}
