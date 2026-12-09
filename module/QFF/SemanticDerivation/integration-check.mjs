// Real HTTP services + real disposable LanceDB; all identities and provider responses are synthetic.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { client } from './src/http.ts';
import { embeddingProvider } from './src/provider.ts';
import { refreshPending } from './src/worker.ts';
import { dispatchChanges } from '../IdentityRepository/src/index-changes.ts';
const qff = fileURLToPath(new URL('../', import.meta.url)), temp = await mkdtemp(join(tmpdir(), 'qff-index-http-'));
const identityRoot = join(temp, 'identities'), checkpoint = join(temp, 'changes.json'), dataset = join(temp, 'dataset');
const identityUrl = 'http://127.0.0.1:17284', repoUrl = 'http://127.0.0.1:17285';
const identities = client(identityUrl), repo = client(repoUrl), children = [];
let inputs = 0, fail = false;
const providerServer = createServer(async (req, res) => {
  let raw = ''; for await (const c of req) raw += c; const body = JSON.parse(raw);
  if (fail) { res.writeHead(429); res.end('PRIVATE_PROVIDER_ERROR'); return; }
  inputs += body.input.length; res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ data: body.input.map((text, index) => ({ index, embedding: [text.length / 100, 0.5] })) }));
});
await new Promise(r => providerServer.listen(0, '127.0.0.1', r));
function start(folder, port, env) {
  const p = spawn('func', ['start', '--address', '127.0.0.1', '--port', String(port)], { cwd: join(qff, folder), env: { ...process.env, FUNCTIONS_WORKER_RUNTIME: 'node', AzureWebJobsStorage: 'UseDevelopmentStorage=true', QFF_FIXTURE_MODE: '1', ...env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = ''; p.stdout.on('data', d => { logs = (logs + d).slice(-4000); }); p.stderr.on('data', d => { logs = (logs + d).slice(-4000); }); children.push(p);
  return { p, logs: () => logs };
}
async function ready(url, process) {
  for (let i = 0; i < 100; i++) { if (process.p.exitCode !== null) throw new Error(process.logs()); try { if ((await fetch(url)).ok) return; } catch {} await new Promise(r => setTimeout(r, 250)); }
  throw new Error(process.logs());
}
try {
  const identityHost = start('IdentityRepository', 17284, { QFF_IDENTITY_ROOT: identityRoot, QFF_INDEX_CHANGES_PATH: checkpoint, QFF_REPOSITORY_API_URL: repoUrl, QFF_INDEX_SYNC_ENABLED: '0', QFF_AI_MODE: 'disabled' });
  const repositoryHost = start('QFFRepository', 17285, { QFF_DATASET_PATH: dataset });
  await Promise.all([ready(`${identityUrl}/api/v1/health`, identityHost), ready(`${repoUrl}/api/v1/health`, repositoryHost)]);
  for (const id of ['AA', 'BB']) await identities('/api/v1/profiles', { external_id: id, identity: { name: `Synthetic ${id}` }, properties: { preferences: [{ preference_id: '11111111-1111-4111-8111-111111111111', keyword: 'sport', definition: 'Golf', kind: 'interest', personas: [{ persona: '', affinity: 1 }] }] }, relations: { relations: [] } });
  const send = async batch => { const ack = await repo('/api/v1/index/changes', batch); assert.equal(ack.batch_id, batch.batch_id); };
  const provider = await embeddingProvider({ EMBEDDING_BASE_URL: `http://127.0.0.1:${providerServer.address().port}/v1`, EMBEDDING_MODEL: 'synthetic', EMBEDDING_DIMENSIONS: '2' });
  const sourceBefore = await readFile(join(identityRoot, 'AA', 'AA-properties.json'), 'utf8');
  // Receiver accepts, sender loses response; persisted pending batch can be safely replayed.
  await assert.rejects(dispatchChanges(async b => { await send(b); throw new Error('Lost acknowledgement'); }, identityRoot, checkpoint));
  await dispatchChanges(send, identityRoot, checkpoint);
  const initial = await refreshPending(repo, identities, provider);
  if (initial.completed !== 2) console.log(JSON.stringify({initial, status:await repo('/api/v1/index/status')}));
  assert.equal(initial.completed, 2);
  assert.equal((await repo('/api/v1/index/status')).stale, false); assert.equal(inputs, 4);
  assert.equal(await readFile(join(identityRoot, 'AA', 'AA-properties.json'), 'utf8'), sourceBefore);
  assert.equal((await repo('/api/v1/index/embeddings/AA')).records.length, 2);
  assert.equal((await repo('/api/v1/index/embeddings/BB')).records.length, 2);
  const file = join(identityRoot, 'AA', 'AA-properties.json'), properties = JSON.parse(sourceBefore);
  for (const definition of ['Tennis', 'Swimming', 'Cycling']) { properties.preferences[0].definition = definition; await writeFile(file, JSON.stringify(properties)); }
  assert.equal((await dispatchChanges(send, identityRoot, checkpoint)).sent, 1);
  assert.equal((await refreshPending(repo, identities, provider)).generated, 1); assert.equal(inputs, 5);
  properties.preferences[0].definition = 'Hiking'; await writeFile(file, JSON.stringify(properties)); await dispatchChanges(send, identityRoot, checkpoint);
  fail = true; assert.equal((await refreshPending(repo, identities, provider)).failed, 1);
  const pending = await repo('/api/v1/index/status'); assert.equal(pending.stale, true); assert.doesNotMatch(JSON.stringify(pending), /PRIVATE_PROVIDER_ERROR/);
  assert.equal((await repo('/api/v1/index/embeddings/AA')).records.length, 2);
  fail = false; assert.equal((await refreshPending(repo, identities, provider)).completed, 1);
  // Preference removal removes just that vector; another identity with the same preference ID stays separate.
  properties.preferences = []; await writeFile(file, JSON.stringify(properties)); await dispatchChanges(send, identityRoot, checkpoint); await refreshPending(repo, identities, provider);
  assert.equal((await repo('/api/v1/index/embeddings/AA')).records.length, 1);
  assert.equal((await repo('/api/v1/index/embeddings/BB')).records.length, 2);
  await rm(join(identityRoot, 'AA'), { recursive: true }); await dispatchChanges(send, identityRoot, checkpoint); await refreshPending(repo, identities, provider);
  assert.equal((await repo('/api/v1/index/embeddings/AA')).records.length, 0);
  assert.equal((await repo('/api/v1/index/status')).stale, false);
  console.log('PASS: real Identity/QFF APIs → durable batched changes → derivation → LanceDB; retry, caching, failure recovery, deletions and identity separation.');
} finally {
  for (const child of children) { try { process.kill(-child.pid, 'SIGTERM'); } catch {} }
  await new Promise(r => providerServer.close(r));
  await Promise.all(children.map(child => child.exitCode !== null ? undefined : new Promise(r => child.once('exit', r))));
  await rm(temp, { recursive: true, force: true });
}
