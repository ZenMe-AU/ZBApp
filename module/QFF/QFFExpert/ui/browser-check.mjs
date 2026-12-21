/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
// Real browser → Expert → Matcher / IDT → real Repository → disposable JSON. Synthetic AI only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openDataset } from '../../QFFRepository/src/repository.ts';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { chromium, expect } from '@playwright/test';
import { client } from '../../SemanticDerivation/src/http.ts';
import { embeddingProvider } from '../../SemanticDerivation/src/provider.ts';
import { refreshPending } from '../../SemanticDerivation/src/worker.ts';
import { dispatchChanges } from '../../IdentityRepository/src/index-changes.ts';
const here = dirname(fileURLToPath(import.meta.url)), qff = resolve(here, '../..'), require = createRequire(import.meta.url);
const temp = await mkdtemp(join(tmpdir(), 'qff-expert-check-'));
const storageTemp = await mkdtemp(join(tmpdir(), 'qff-expert-storage-check-'));
const ports = { storage: 17282, repo: 17281, idt: 17283, matcher: 17292, expert: 17291, ui: 15291 };
const url = name => `http://127.0.0.1:${ports[name]}`;
const processes = [], aiRequests = [];
let browser, failTwin = false, embeddingCalls = 0;
const provider = createServer(async (req, res) => {
  const json = (data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
  try {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const data = JSON.parse(raw);
    if(req.url === '/v1/embeddings') { embeddingCalls++; return json({data:data.input.map((text,index)=>({index,embedding:text.toLowerCase().includes('hiking')?[1,0]:[0,1]}))}); }
    const input = JSON.parse(data.messages[1].content);
    aiRequests.push(input);
    if (failTwin && input.question) return json({ error: 'SYNTHETIC_PRIVATE_PROVIDER_ERROR' }, 503);
    let answer;
    if (input.definition === 'Who lives in Brisbane?') {
      answer = { plan: { target: 'Residents', interpretation: 'Residence is an attribute, not a preference.', conditions: [], shared_required_ids: [], required_alternatives: [] }, assessments: [] };
    }
    else if (input.definition) {
      const term = input.definition.toLowerCase().includes('camping') ? 'camping' : input.definition.toLowerCase().includes('cars') ? 'cars' : 'hiking';
      const conditions = [
        { id: 'c1', label: `Enjoys ${term}`, definition_quote: input.definition, requirement: 'required', reason: 'Explicit target interest.', question: `Do you enjoy ${term}?` },
        ...(input.definition.toLowerCase().includes('swimming') ? [{ id: 'c2', label: 'Enjoys swimming', definition_quote: input.definition, requirement: 'optional', reason: 'Preferred additional interest.', question: 'Do you enjoy swimming?' }] : []),
      ];
      answer = { plan: { shared_required_ids: ['c1'], target: `People who enjoy ${term}`, interpretation: `${term} is required; other stated preferences are optional.`, required_alternatives: [['c1']], conditions }, assessments: input.candidate_identities.map(c => ({
        identity_id: c.identity_id, summary: 'Assessment of recorded interests.', conditions: conditions.map((condition, i) => {
          const positive = input.definition.includes('no matching test') ? 'UNRECORDED_TEST' : i ? 'Enjoys swimming.' : `Enjoys ${term}.`, negative = input.definition.includes('no matching test') ? 'UNRECORDED_NEGATIVE_TEST' : i ? 'Dislikes swimming.' : `Dislikes ${term}.`;
          const source = c.sources.find(s => s.text.includes(positive) || s.text.includes(negative));
          return { condition_id: condition.id, status: source ? source.text.includes(positive) ? 'matched' : 'not_matched' : 'unknown', explanation: source ? 'Recorded interest.' : 'Not recorded.', evidence: source ? [{ source_id: source.source_id, quote: source.text.includes(positive) ? positive : negative }] : [] };
        }),
      })) };
      for (const row of answer.assessments) {
        row.unknown_conditions = row.conditions.filter(c => c.status === 'unknown').map(c => c.condition_id);
        row.known_conditions = row.conditions.filter(c => c.status !== 'unknown');
        delete row.conditions;
        delete row.summary;
      }
    }
    else if (input.assessment || input.candidate) answer = { approved: true };
    else {
      const assess = (sources, id) => {
        const term = input.criteria.toLowerCase().includes('camping') ? 'camping' : input.criteria.toLowerCase().includes('cars') ? 'cars' : 'hiking';
        const positive = `Enjoys ${term}.`, negative = `Dislikes ${term}.`;
        const source = sources.find(s => s.text.includes(positive) || s.text.includes(negative));
        const status = !source ? 'insufficient_info' : source.text.includes(positive) ? 'match' : 'no_match';
        const summary = !source ? `${term} preference is not recorded.` : status === 'match' ? positive : negative;
        return { ...(id?{identity_id:id}:{}), status, [input.question ? 'reply' : 'summary']: summary,
          ...(input.question ? { matching_evidence: source ? [{ source_id: source.source_id || source.id, quote: status === 'match' ? positive : negative }] : [] } : {}),
          evidence: source ? [{ source_id: source.source_id || source.id, quote: status === 'match' ? positive : negative }] : [], unknowns: source ? [] : [`${term} preference`] };
      };
      answer = assess(input.sources);
    }
    json({ usage: { prompt_tokens: 123, completion_tokens: 45, total_tokens: 168 }, choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }] });
  } catch { json({ error: 'Synthetic provider rejected the request.' }, 500); }
});
await new Promise(r => provider.listen(0, '127.0.0.1', r));
const providerUrl = `http://127.0.0.1:${provider.address().port}/v1`;
function start(command, args, cwd, env = {}) {
  const child = spawn(command, args, { cwd, env: { ...process.env, FUNCTIONS_WORKER_RUNTIME: 'node', AzureWebJobsStorage: 'UseDevelopmentStorage=true', QFF_FIXTURE_MODE: '1', ...env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { logs = (logs + data).slice(-6000); });
  child.on('error', error => { logs += error.message; }); processes.push(child); return { child, logs: () => logs };
}
async function ready(endpoint, proc) {
  for (let i = 0; i < 160; i++) {
    if (proc.child.exitCode !== null) throw new Error(proc.logs());
    try { if ((await fetch(endpoint)).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error(`Not ready: ${endpoint}\n${proc.logs()}`);
}
async function api(path, method = 'GET', body) {
  const res = await fetch(`${url('repo')}/api/v1${path}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert(res.ok, `${path}: ${res.status} ${await res.clone().text()}`); return res.json();
}
async function snapshot(dir, entries = {}) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.name.endsWith('-twin-history.jsonl')) continue;
    if (item.isDirectory()) await snapshot(path, entries); else entries[path] = await readFile(path, 'utf8');
  }
  return entries;
}
try {
  const legacyExpert = { version: 1, expert_id: randomUUID(), name: 'Legacy synthetic expert', purpose: 'Test migration', definition: 'Find hikers', revision: 3, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };
  const legacyJson = JSON.stringify(legacyExpert);
  await mkdir(join(storageTemp, 'agents'));
  await writeFile(join(storageTemp, 'agents', `${legacyExpert.expert_id}.json`), legacyJson);
  const repo = start('func', ['start', '--address', '127.0.0.1', '--port', String(ports.repo)], join(qff, 'IdentityRepository'), { QFF_IDENTITY_ROOT: temp, QFF_AI_MODE: 'disabled', QFF_INDEX_SYNC_ENABLED: '0' });
  const idt = start('func', ['start', '--address', '127.0.0.1', '--port', String(ports.idt)], join(qff, 'IDT/func'), {
    QFF_IDENTITY_API_URL: url('repo'), IDT_AI_MODE: 'live', IDT_LLM_BASE_URL: providerUrl, IDT_LLM_MODEL: 'synthetic', IDT_LLM_API_KEY: '', IDT_LLM_TIMEOUT_MS: '10000',
  });
  const matcher = start('func', ['start', '--address', '127.0.0.1', '--port', String(ports.matcher)], join(qff, 'QFFMatcher/func'), {
    QFF_IDENTITY_API_URL: url('repo'), QFF_REPOSITORY_API_URL:url('storage'), EMBEDDING_BASE_URL:providerUrl, EMBEDDING_MODEL:'synthetic', EMBEDDING_MODEL_VERSION:'test', EMBEDDING_DIMENSIONS:'2', EMBEDDING_API_KEY:'', MATCHER_AI_MODE: 'live', MATCHER_LLM_BASE_URL: providerUrl, MATCHER_LLM_MODEL: 'synthetic', MATCHER_LLM_API_KEY: '', MATCHER_LLM_TIMEOUT_MS: '10000',
  });
  const storage = start('func', ['start', '--address', '127.0.0.1', '--port', String(ports.storage)], join(qff, 'QFFRepository'), { QFF_DATASET_PATH: join(storageTemp, 'lance') });
  const expert = start('func', ['start', '--address', '127.0.0.1', '--port', String(ports.expert)], resolve(here, '../func'), { QFF_MATCHER_API_URL: url('matcher'), QFF_IDT_API_URL: url('idt'), QFF_REPOSITORY_API_URL: url('storage'), QFF_EXPERT_DEFINITIONS_ROOT: join(storageTemp, 'definitions'), QFF_EXPERT_AGENTS_ROOT: join(storageTemp, 'agents') });
  const ui = start(process.execPath, [join(dirname(require.resolve('vite/package.json')), 'bin/vite.js'), '--port', String(ports.ui), '--strictPort'], here, { QFF_EXPERT_API_URL: url('expert') });
  await Promise.all([ready(`${url('storage')}/api/v1/health`, storage), ready(`${url('repo')}/api/v1/profiles`, repo), ready(`${url('idt')}/api/v1/health`, idt), ready(`${url('matcher')}/api/v1/health`, matcher), ready(`${url('expert')}/api/v1/health`, expert), ready(url('ui'), ui)]);
  const pref = (i, definition, affinity = .8) => ({ preference_id: `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`, keyword: definition, definition, kind: 'interest', personas: [{ persona: '', affinity }] });
  for (const [id, prefs] of [['AA', [pref(1, 'Enjoys hiking.'), pref(2, 'Dislikes camping.', -.8)]], ['BB', [pref(3, 'Enjoys hiking.')]], ['CC', [pref(4, 'Enjoys cars.'), pref(5, 'Dislikes hiking.', -.8)]]]) {
    await api('/profiles', 'POST', { external_id: id, identity: { name: `Synthetic ${id}` }, properties: { preferences: prefs }, relations: { relations: [] } });
    await writeFile(join(temp, id, `${id}-buddy.json`), JSON.stringify({ version: 1, identity_id: id, conversations: [], proposals: [], private_sentinel: 'BUDDY_MUST_NOT_ENTER_RESEARCH' }));
  }
  const repoCall=client(url('storage')), identityCall=client(url('repo'));
  await dispatchChanges(async batch=>{await repoCall('/api/v1/index/changes',batch);},temp,join(storageTemp,'index-checkpoint.json'));
  const embedder=await embeddingProvider({EMBEDDING_BASE_URL:providerUrl,EMBEDDING_MODEL:'synthetic',EMBEDDING_MODEL_VERSION:'test',EMBEDDING_DIMENSIONS:'2'});
  assert.equal((await refreshPending(repoCall,identityCall,embedder)).completed,3);
  const before = await snapshot(temp), embeddingsBeforeSearch=embeddingCalls;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(20000);
  const errors = [], requests = [], logs = [];
  page.on('console', async message => { if (message.text().includes('[QFF Expert]')) logs.push(await Promise.all(message.args().map(arg => arg.jsonValue()))); });
  page.on('dialog', dialog => dialog.accept());
  page.on('pageerror', e => errors.push(e.message)); page.on('request', r => requests.push(r.url()));
  await page.goto(url('ui'));
  await page.locator('#research-mode').click();
  await expect(page.locator('#grid')).toHaveAttribute('aria-label', 'Research findings');
  await expect(page.locator('#run')).toHaveText('Search');
  await expect(page.locator('#expert-editor')).not.toBeVisible();
  async function run(action, criteria) {
    await page.getByLabel('What would you like to explore?').fill(criteria);
    await page.getByLabel('Research action').selectOption(action);
    const response = page.waitForResponse(r => r.url().includes('/api/v1/research/') && r.request().method() === 'POST');
    await page.locator('#run').click();
    const result = await response; assert.equal(result.status(), 200, await result.text());
    await page.waitForFunction(() => !document.querySelector('#app').hasAttribute('aria-busy'));
    return result.json();
  }
  let addRankingWarning = true;
  await page.route('**/api/v1/research/search', async route => {
    if (!addRankingWarning || route.request().method() !== 'POST') return route.continue();
    addRankingWarning = false;
    const upstream = await route.fetch(), result = await upstream.json();
    result.warnings = [...(result.warnings || []), 'Semantic ranking was unavailable; every current candidate was evaluated in source order.'];
    await route.fulfill({ response: upstream, contentType: 'application/json', body: JSON.stringify(result) });
  });
  const first = await run('search', 'Enjoys hiking');
  assert.equal(first.metrics.total_tokens, 168);
  await expect(page.locator('#search-warnings, #ignored-attributes')).toHaveCount(0);
  await page.unroute('**/api/v1/research/search');
  await expect(page.locator('.search-progress .research-progress')).toHaveAttribute('data-state', 'complete');
  await page.getByLabel('What would you like to explore?').fill('Edited research criteria');
  await expect(page.locator('.search-progress .research-progress')).toHaveAttribute('data-state', 'idle');
  await expect(page.locator('.search-progress .progress-value')).not.toBeVisible();
  await page.getByLabel('What would you like to explore?').fill('Enjoys hiking');
  await expect(page.locator('#research-trail-title')).toHaveText('Research trail · 1 step');
  await page.locator('#research-trail-title').click();
  await expect(page.locator('#research-trail-steps')).toContainText('Enjoys hiking');
  await page.locator('#research-trail-title').click();
  assert.equal(aiRequests.filter(r=>r.candidate_identities).length,1); assert.equal(embeddingCalls-embeddingsBeforeSearch,1);
  assert.equal(first.total_identities, 3); assert.equal(first.findings.filter(f => f.status === 'match').length, 2);
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(2);
  const tableWidth = (await page.locator('#grid').boundingBox()).width;
  await page.getByRole('button', { name: 'Synthetic AA', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  assert.equal((await page.locator('#grid').boundingBox()).width, tableWidth, 'Opening details must not reflow the table');
  await page.locator('#detail .evidence-section summary').click();
  await page.locator('#detail blockquote').first().waitFor();
  await page.screenshot({ path: '/tmp/qff-expert-detail.png', fullPage: true });
  const gridTop = (await page.locator('#grid').boundingBox()).y;
  await page.locator('#question-tab').click();
  await expect(page.locator('#inspector-title')).toHaveText('Synthetic AA');
  await expect(page.locator('#ask')).toBeEnabled();
  assert.equal((await page.locator('#grid').boundingBox()).y, gridTop, 'Selection actions must not push the table down');
  await page.getByLabel('Message digital twin', { exact: true }).fill('What recorded interest supports this search?');
  let response = page.waitForResponse(r => r.url().endsWith('/research/query'));
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  assert.equal((await response).status(), 200);
  await page.waitForFunction(() => !document.querySelector('#app').hasAttribute('aria-busy'));
  await expect(page.locator('#question-results')).toContainText('Enjoys hiking.');
  await expect(page.locator('body')).not.toContainText('Semantic ranking was unavailable');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.screenshot({ path: '/tmp/qff-expert-desktop.png', fullPage: true });
  // Simulate a response lost after the server committed. Retrying must reuse the same save ID.
  let loseSaveResponse = true;
  await page.route('**/api/v1/research/saved', async route => {
    if (route.request().method() !== 'POST' || !loseSaveResponse) return route.continue();
    const saved = await route.fetch(); assert.equal(saved.status(), 200, await saved.text()); loseSaveResponse = false;
    await route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'Synthetic lost save response. Retry saving.' }) });
  });
  await page.locator('#save-research').click(); await page.getByLabel('Research name').fill('Hiking study');
  await page.locator('#save-research-form button[type=submit]').click();
  await expect(page.locator('#library-error')).toContainText('Please try again', { timeout: 20000 });
  assert.doesNotMatch(await page.locator('body').innerText(), /Synthetic lost save response/);
  await expect.poll(() => JSON.stringify(logs)).toContain('Synthetic lost save response');
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(2);
  await page.locator('#save-research-form button[type=submit]').click();
  await expect(page.locator('#research-library')).not.toBeVisible();
  await expect(page.locator('#save-status')).toContainText('v1');
  await page.unroute('**/api/v1/research/saved');
  let savedDefinitions = await (await fetch(`${url('expert')}/api/v1/research/saved`)).json();
  assert.equal(savedDefinitions.definitions.length, 1); assert.equal(savedDefinitions.definitions[0].revision, 1);
  const savedId = savedDefinitions.definitions[0].definition_id;

  const narrowed = await run('narrow', 'Enjoys camping');
  assert.deepEqual(narrowed.findings.map(f => f.status), ['no_match', 'insufficient_info']);
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(0);
  await expect(page.locator('#toggle-diagnostics, #search-details')).toHaveCount(0);
  await expect.poll(() => JSON.stringify(logs)).toContain('insufficient_info');
  const expanded = await run('expand', 'Enjoys cars');
  assert.equal(expanded.total_identities, 3);
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(1);
  await page.locator('.ag-row[row-id="CC"] input[type=checkbox]').check();
  await page.getByRole('button', { name: 'Ask selected twins', exact: true }).click();
  await page.getByLabel('Message digital twin', { exact: true }).fill('What recorded interest supports this search?');
  failTwin = true;
  response = page.waitForResponse(r => r.url().endsWith('/research/query'));
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  const failed = await (await response).json(); assert.equal(failed.complete, false);
  await page.waitForFunction(() => !document.querySelector('#app').hasAttribute('aria-busy'));
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(1);
  await expect(page.locator('.ag-row[row-id="CC"]')).toBeVisible();
  assert.doesNotMatch(await page.locator('body').innerText(), /SYNTHETIC_PRIVATE_PROVIDER_ERROR/);
  await expect(page.locator('.twin-chat-error')).toBeVisible();
  await page.getByRole('button', { name: 'Close details' }).click();
  failTwin = false;
  await page.route('**/api/v1/research/search', route => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'Synthetic search unavailable. Previous findings have been kept.' }) }));
  await page.getByLabel('Research action').selectOption('search');
  await page.locator('#run').click(); await expect(page.locator('#error')).toContainText('Please try again');
  assert.doesNotMatch(await page.locator('body').innerText(), /Synthetic search unavailable/);
  await expect.poll(() => JSON.stringify(logs)).toContain('Synthetic search unavailable');
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(1);
  await page.unroute('**/api/v1/research/search');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: '/tmp/qff-expert-mobile.png', fullPage: true });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No page-level horizontal overflow');
  await page.getByRole('button', { name: 'Synthetic CC', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  assert((await page.getByRole('dialog').boundingBox()).width <= 390);
  await page.locator('#question-tab').click();
  await expect(page.locator('#inspector-title')).toHaveText('Synthetic CC');
  await expect(page.locator('#ask')).toBeEnabled();
  await page.screenshot({ path: '/tmp/qff-expert-mobile-detail.png', fullPage: true });
  await page.keyboard.press('Escape');
  // Save the refined list, then reload and reopen old/new versions without any AI call.
  await page.locator('#save-research').click();
  await page.locator('#save-research-form button[type=submit]').click();
  await expect(page.locator('#research-library')).not.toBeVisible();
  await expect(page.locator('#save-status')).toContainText('v2');
  const callsBeforeOpen = aiRequests.length;
  await page.reload();
  await page.locator('#research-mode').click();
  await page.locator('#browse-research').click();
  await page.getByLabel('Version of Hiking study').selectOption({ label: 'Version 1 · 2 steps' });
  await page.getByRole('button', { name: 'Open Hiking study', exact: true }).click();
  await expect(page.locator('#research-library')).not.toBeVisible();
  await expect(page.getByLabel('What would you like to explore?')).toHaveValue('Enjoys hiking');
  await expect(page.locator('body')).not.toContainText('Semantic ranking was unavailable');
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(2);
  await page.getByRole('button', { name: 'Synthetic AA', exact: true }).click();
  await expect(page.locator('#detail')).toContainText('Enjoys hiking.');
  await page.locator('#question-tab').click();
  await expect(page.locator('.twin-question')).toContainText('What recorded interest supports this search?');
  await expect(page.locator('.twin-reply')).toContainText('Enjoys hiking.');
  await page.keyboard.press('Escape');
  await page.locator('#browse-research').click();
  await page.getByRole('button', { name: 'Open Hiking study', exact: true }).click();
  await expect(page.locator('#research-library')).not.toBeVisible();
  await expect(page.getByLabel('What would you like to explore?')).toHaveValue('Enjoys cars');
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(1);
  await expect(page.locator('.ag-row[row-id="CC"]')).toBeVisible();
  assert.equal(aiRequests.length, callsBeforeOpen, 'Opening saved versions must not rerun paid AI');
  const savedOnDisk = JSON.parse(await readFile(join(storageTemp, 'definitions', `${savedId}.json`), 'utf8'));
  assert.equal(savedOnDisk.revisions.length, 2);
  const stored = await (await fetch(`${url('storage')}/api/v1/expert/snapshots/${savedOnDisk.revisions[1].snapshot_id}`)).json();
  assert.equal(stored.payload.steps[0].result.metrics.total_tokens, 168, 'Research retains reported usage after save and reopen');
  assert.equal(stored.definition_id, savedId); assert.equal(stored.payload.steps.length, 5);
  await page.screenshot({ path: '/tmp/qff-expert-saved.png', fullPage: true });
  assert.deepEqual(errors, []);
  assert(!requests.some(r => [ports.repo, ports.idt, ports.matcher, ports.expert, ports.storage].some(p => r.includes(`:${p}/`))), 'Browser calls only its Expert proxy');
  assert.doesNotMatch(JSON.stringify(aiRequests), /BUDDY_MUST_NOT_ENTER_RESEARCH/);
  const auditFiles = (await readdir(temp, { recursive: true })).filter(path => path.endsWith('-twin-history.jsonl'));
  assert(auditFiles.length > 0);
  assert(auditFiles.some(path => path.includes('AA')));
  assert.deepEqual(await snapshot(temp), before, 'Search and questions must not mutate identity or Buddy files');
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.locator('#expert-mode').click();
  await expect(page.getByRole('heading', { name: 'Expert matches' })).toHaveCount(0);
  await expect(page.locator('#run')).toHaveText('Search');
  await expect(page.locator('#research-trail')).not.toBeVisible();
  await expect(page.getByLabel('Expert name', { exact: true })).not.toBeVisible();
  assert.equal(await page.locator('#criteria').evaluate(el => getComputedStyle(el).resize), 'vertical');
  await page.getByLabel('Who are you looking for?', { exact: true }).fill('Find people who enjoy hiking, preferably swimming. At least an 80% match.');
  const expertCalls = aiRequests.length, expertEmbeddingCalls = embeddingCalls;
  response = page.waitForResponse(r => r.url().endsWith('/experts/search'));
  await page.locator('#run').click();
  const expertResult = await (await response).json();
  await page.waitForFunction(() => !document.querySelector('#app').hasAttribute('aria-busy'));
  assert.equal(aiRequests.length - expertCalls, 1); assert.equal(embeddingCalls - expertEmbeddingCalls, 1);
  assert.equal(expertResult.metrics.plan_cache_hit, 0); assert.equal(expertResult.metrics.ai_calls, 1); assert.equal(expertResult.findings.filter(f => f.status === 'match').length, 0);
  assert.equal(expertResult.findings.find(f => f.identity_id === 'AA').evaluation.score, 50);
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(0);
  await page.locator('#match-percentage').fill('50');
  response = page.waitForResponse(r => r.url().endsWith('/experts/search')); await page.locator('#run').click(); await response;
  await page.waitForFunction(() => !document.querySelector('#app').hasAttribute('aria-busy'));
  await page.locator('#ai-usage').click();
  await expect(page.getByRole('dialog', { name: 'AI usage', exact: true })).toContainText('Completed runs on this browser');
  await page.getByRole('dialog', { name: 'AI usage', exact: true }).getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('#search-help').click();
  await expect(page.getByRole('dialog', { name: 'Search help', exact: true })).toContainText('Unknown information does not count');
  await page.getByRole('dialog', { name: 'Search help', exact: true }).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(2);
  for (const id of ['AA', 'BB']) {
    const missing = await api(`/profiles/${id}/missing-info/questions`);
    assert.equal(missing.total, 1); assert.equal(missing.rows[0].question, 'Do you enjoy swimming?');
  }
  assert.equal((await api('/profiles/CC/missing-info/questions')).total, 0);
  await expect(page.getByText('Do you want to save this expert?', { exact: true })).toHaveCount(0);
  assert.equal((await (await fetch(`${url('expert')}/api/v1/experts`)).json()).agents.length, 1, 'Searching does not save another Expert; the legacy Expert was imported');
  await page.locator('#edit-expert').click();
  await expect(page.getByLabel('Expert name', { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#expert-save-dialog')).not.toBeVisible();
  await page.locator('#edit-expert').click();
  await page.getByLabel('Expert name', { exact: true }).fill('Outdoor specialist');
  await expect(page.getByLabel('Type', { exact: true })).toHaveCount(0);
  await page.route('**/api/v1/experts', async route => {
    if (route.request().method() === 'POST') await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Synthetic save unavailable' }) });
    else await route.continue();
  });
  await page.locator('#save-expert').click();
  await expect(page.locator('#expert-save-error')).toContainText('Couldn’t save this expert');
  await expect(page.getByLabel('Expert name', { exact: true })).toHaveValue('Outdoor specialist');
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(2);
  await page.unroute('**/api/v1/experts');
  await page.locator('#save-expert').click();
  await expect(page.locator('#expert-save-dialog')).not.toBeVisible();
  await expect(page.locator('#expert-note')).toHaveText('Expert saved');
  await expect(page.locator('#expert-type-badge')).toHaveCount(0);
  response = page.waitForResponse(r => r.url().endsWith('/experts/search')); await page.locator('#run').click();
  const repeated = await (await response).json();
  assert.equal(repeated.metrics.plan_cache_hit, 1); assert.equal(repeated.metrics.ai_calls, 1);
  assert.deepEqual(repeated.plan, expertResult.plan);
  assert.ok(aiRequests.at(-1).supplied_plan);
  await page.waitForFunction(() => !document.querySelector('#app').hasAttribute('aria-busy'));
  assert.equal((await api('/profiles/AA/missing-info/questions')).total, 1, 'Repeat search deduplicates questions');
  await page.getByRole('button', { name: 'Synthetic AA', exact: true }).click();
  await expect(page.locator('#detail .condition-table')).toContainText('Enjoys swimming');
  await expect(page.locator('#detail .source-details')).toContainText('Your request:');
  await expect(page.locator('#detail .source-details')).not.toHaveAttribute('open', '');
  await expect(page.locator('#detail .revision')).toHaveCount(0);
  await expect(page.locator('.ag-header-cell[col-id="status"]')).toHaveCount(0);
  await expect(page.locator('#detail')).toContainText('Known information for this match: 50%.');
  await page.screenshot({ path: '/tmp/qff-expert-customer-detail.png', fullPage: true });
  await page.keyboard.press('Escape');
  await page.screenshot({ path: '/tmp/qff-expert-agent-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert((await page.locator('#expert-choice').boundingBox()).width >= 140, 'Saved agent name remains readable on mobile');
  await page.screenshot({ path: '/tmp/qff-expert-agent-mobile.png', fullPage: true });
  await page.reload();
  await page.getByLabel('Saved expert', { exact: true }).selectOption({ label: 'Outdoor specialist' });
  await expect(page.getByLabel('Who are you looking for?', { exact: true })).toHaveValue('Find people who enjoy hiking, preferably swimming. At least an 80% match.');
  // The old index still says BB likes hiking; live source evidence must win immediately.
  const bb = await api('/profiles/BB');
  const preference = bb.profile.properties.preferences[0];
  const edited = await fetch(`${url('repo')}/api/v1/profiles/BB/preferences/${preference.preference_id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': bb.revision }, body: JSON.stringify({ keyword: 'Hiking', kind: preference.kind, definition: 'Dislikes hiking.', personas: [{ persona: '', affinity: -.8 }] }) });
  assert.equal(edited.status, 200, await edited.text());
  response = page.waitForResponse(r => r.url().endsWith('/experts/search')); await page.locator('#run').click();
  const fresh = await (await response).json(); assert.equal(fresh.metrics.plan_cache_hit, 1); assert.equal(fresh.findings.find(f => f.identity_id === 'BB').status, 'no_match');
  await page.waitForFunction(() => !document.querySelector('#app').hasAttribute('aria-busy'));
  const beforeRefresh = embeddingCalls;
  await dispatchChanges(async batch => { await repoCall('/api/v1/index/changes', batch); }, temp, join(storageTemp, 'index-checkpoint.json'));
  const refreshed = await refreshPending(repoCall, identityCall, embedder);
  assert.equal(refreshed.completed, 1); assert.equal(embeddingCalls - beforeRefresh, 1, 'Only the changed identity requires new embedding work');
  await expect(page.locator('.search-progress .research-progress')).toHaveAttribute('data-state', 'complete');
  await page.getByLabel('Who are you looking for?', { exact: true }).fill('no matching test');
  await expect(page.locator('.search-progress .research-progress')).toHaveAttribute('data-state', 'idle');
  await expect(page.locator('.search-progress .progress-label')).not.toBeVisible();
  response = page.waitForResponse(r => r.url().endsWith('/experts/search')); await page.locator('#run').click();
  const changedDefinition = await (await response).json();
  assert.equal(changedDefinition.metrics.plan_cache_hit, 0);
  assert.equal(aiRequests.at(-1).supplied_plan, undefined);
  await page.waitForFunction(() => !document.querySelector('#app').hasAttribute('aria-busy'));
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(0);
  await expect(page.locator('#grid')).toContainText('No confirmed matches yet');
  await expect(page.getByText('Do you want to save these expert changes?', { exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.locator('#edit-expert').click();
  await expect(page.getByLabel('Expert name', { exact: true })).toHaveValue('Outdoor specialist');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert((await page.locator('#expert-save-dialog').boundingBox()).width <= 375);
  await page.screenshot({ path: '/tmp/qff-expert-save-mobile.png', fullPage: true });
  await page.getByLabel('Matching criteria', { exact: true }).fill('A cancelled criteria edit');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByLabel('Who are you looking for?', { exact: true })).toHaveValue('no matching test');
  response = page.waitForResponse(r => r.url().endsWith('/experts/search')); await page.locator('#run').click(); await response;
  await page.waitForFunction(() => !document.querySelector('#app').hasAttribute('aria-busy'));
  const savedAgent = (await (await fetch(`${url('expert')}/api/v1/experts`)).json()).agents[0];
  assert.equal(savedAgent.revision, 1); assert.match(savedAgent.definition, /hiking/);
  assert.equal(savedAgent.expert_type, undefined);
  const beforeCriteriaSave = aiRequests.length;
  await page.locator('#edit-expert').click();
  await expect(page.getByLabel('Purpose', { exact: true })).toHaveCount(0);
  const revisedCriteria = 'Find people who enjoy hiking, preferably swimming on weekends.';
  await page.getByLabel('Matching criteria', { exact: true }).fill(revisedCriteria);
  const saveRequest = page.waitForRequest(r => r.url().endsWith('/experts') && r.method() === 'POST');
  await page.locator('#save-expert').click();
  assert.equal('purpose' in (await saveRequest).postDataJSON(), false);
  await expect(page.locator('#expert-save-dialog')).not.toBeVisible();
  await expect(page.getByLabel('Who are you looking for?', { exact: true })).toHaveValue(revisedCriteria);
  assert.equal(aiRequests.length, beforeCriteriaSave, 'Editing an Expert must not run AI');
  await expect(page.locator('.search-progress .research-progress')).toHaveAttribute('data-state', 'idle');
  const updatedAgent = (await (await fetch(`${url('expert')}/api/v1/experts`)).json()).agents[0];
  assert.equal(updatedAgent.revision, 2); assert.equal(updatedAgent.definition, revisedCriteria);
  assert.equal('purpose' in updatedAgent, false);
  await page.reload();
  await page.getByLabel('Saved expert', { exact: true }).selectOption({ label: 'Outdoor specialist' });
  await expect(page.getByLabel('Who are you looking for?', { exact: true })).toHaveValue(updatedAgent.definition);
  await page.locator('#edit-expert').click();
  await expect(page.getByLabel('Matching criteria', { exact: true })).toHaveValue(revisedCriteria);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  // Search must use exactly the visible criteria.
  await page.route('**/api/v1/experts/search', async route => {
    assert.equal(route.request().postDataJSON().criteria, updatedAgent.definition);
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Criteria request verified' }) });
  });
  response = page.waitForResponse(r => r.url().endsWith('/experts/search'));
  await page.locator('#run').click(); await response;
  await page.waitForFunction(() => !document.querySelector('#app').hasAttribute('aria-busy'));
  await page.unroute('**/api/v1/experts/search');
  await page.locator('#research-mode').click();
  await expect(page.locator('#research-trail')).not.toBeVisible();
  await expect(page.locator('#status-text')).toHaveText('Enter a research question to begin.');
  await expect(page.locator('#grid')).toContainText('Start a research question');
  await run('search', 'Enjoys cars');
  await expect(page.locator('#research-trail-title')).toHaveText('Research trail · 1 step');
  await page.locator('#expert-mode').click();
  await expect(page.getByLabel('Who are you looking for?', { exact: true })).toHaveValue(updatedAgent.definition);
  await expect(page.locator('#run')).toHaveText('Search');
  await expect(page.locator('#grid')).toContainText('Find the right people');
  await page.locator('#research-mode').click();
  await expect(page.locator('#research-trail-title')).toHaveText('Research trail · 1 step');
  await expect(page.getByLabel('What would you like to explore?')).toHaveValue('Enjoys cars');
  await page.locator('#research-trail-title').click();
  await page.screenshot({ path: '/tmp/qff-research-trail-mobile.png', fullPage: true });


  // The numeric setting reaches Matcher and changes decisions, without changing the criteria.
  await page.locator('#expert-mode').click();
  const threshold = page.getByRole('spinbutton', { name: 'Min. match', exact: true });
  await expect(threshold).toHaveValue('50');
  await threshold.fill('80');
  const aa = await api('/profiles/AA'), hiking = aa.profile.properties.preferences[0];
  const update = await fetch(`${url('repo')}/api/v1/profiles/AA/preferences/${hiking.preference_id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': aa.revision }, body: JSON.stringify({ keyword: hiking.keyword, kind: hiking.kind, definition: 'Enjoys hiking. Dislikes swimming.', personas: hiking.personas }) });
  assert.equal(update.status, 200, await update.text());
  for (const [value, expected] of [['50', 'match'], ['80', 'no_match']]) {
    await threshold.fill(value);
    await expect(page.locator('.ag-row[row-id]')).toHaveCount(0);
    await expect(page.locator('.search-progress .research-progress')).toHaveAttribute('data-state', 'idle');
    response = page.waitForResponse(r => r.url().endsWith('/experts/search'));
    await page.locator('#run').click();
    const matched = await (await response).json();
    const finding = matched.findings.find(f => f.identity_id === 'AA');
    assert.equal(finding.evaluation.score, 50); assert.equal(finding.evaluation.threshold, Number(value)); assert.equal(finding.status, expected);
    assert.equal(matched.metrics.assessment_cache_hit, value === '80' ? 1 : 0);
    assert.equal(matched.metrics.ai_calls, value === '80' ? 0 : 1);
    assert.equal(matched.metrics.embedding_calls, value === '80' ? 0 : 1);
    await page.waitForFunction(() => !document.querySelector('#app').hasAttribute('aria-busy'));
  }
  await threshold.fill('50');
  await page.locator('#edit-expert').click(); await page.locator('#save-expert').click();
  await expect(page.locator('#expert-save-dialog')).not.toBeVisible();
  await page.reload();
  await page.getByLabel('Saved expert', { exact: true }).selectOption({ label: 'Outdoor specialist' });
  await expect(page.getByRole('spinbutton', { name: 'Min. match', exact: true })).toHaveValue('50');
  await expect(page.locator('#criteria')).toHaveValue(updatedAgent.definition);
  assert.equal(await page.evaluate(() => localStorage.getItem('qff-expert-match-percentage')), null);
  // A separate browser context has no local storage and restores the same DB configuration.
  const other = await browser.newPage(); await other.goto(url('ui'));
  await other.getByLabel('Saved expert', { exact: true }).selectOption({ label: 'Outdoor specialist' });
  await expect(other.locator('#match-percentage')).toHaveValue('50');
  await expect(other.locator('#criteria')).toHaveValue(updatedAgent.definition);
  await other.close();
  await page.getByLabel('Who are you looking for?', { exact: true }).fill('Hiking');
  await page.getByRole('spinbutton', { name: 'Min. match', exact: true }).fill('101');
  assert.equal(await page.locator('#research-form').evaluate(form => form.checkValidity()), false);
  console.log('PASS: match percentage defaults to 80, persists across reload, rejects invalid input and changes real Matcher decisions at 50/80.');

  const agentsOnDisk = await readdir(join(storageTemp, 'agents'));
  assert.deepEqual(agentsOnDisk, [`${legacyExpert.expert_id}.json`]);
  assert.equal(await readFile(join(storageTemp, 'agents', agentsOnDisk[0]), 'utf8'), legacyJson, 'Legacy backup is unchanged; new configurations are not JSON files');
  const dataset = await openDataset(join(storageTemp, 'lance'));
  const storedExperts = await (await dataset.openTable('expert_configurations')).query().where('deleted = false').toArray();
  assert.equal(storedExperts.length, 2);
  const dbExpert = storedExperts.find(r => r.expert_id === updatedAgent.expert_id);
  assert.equal(dbExpert.match_threshold, 50); assert.ok(storedExperts.every(row => !('purpose' in row)));
  assert.equal(dbExpert.definition, updatedAgent.definition);
  await page.getByLabel('Saved expert', { exact: true }).selectOption({ label: 'Legacy synthetic expert' });
  await expect(page.locator('#match-percentage')).toHaveValue('80');
  await expect(page.locator('#criteria')).toHaveValue('Find hikers');
  await page.locator('#edit-expert').click();
  await page.locator('#delete-expert').click();
  await expect(page.locator('#expert-save-dialog')).not.toBeVisible();
  await expect(page.locator('#expert-note')).toHaveText('Expert deleted');
  await page.reload();
  await expect(page.locator('#expert-choice option')).toHaveCount(2);
  // Reimporting a retained JSON backup must not resurrect a deletion.
  const retryImport = await fetch(`${url('storage')}/api/v1/expert/configurations/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: legacyJson });
  assert.deepEqual(await retryImport.json(), { imported: false });
  const configs = await (await fetch(`${url('storage')}/api/v1/expert/configurations`)).json();
  assert.equal(configs.agents.length, 1); assert.equal(configs.agents[0].expert_id, updatedAgent.expert_id);
  console.log('PASS: real LanceDB migration, saved question/threshold, reload and separate browser context, deletion, and unchanged legacy backup.');
  await page.locator('#new-expert').click();
  await page.locator('#criteria').fill('Who lives in Brisbane?');
  response = page.waitForResponse(r => r.url().endsWith('/experts/search'));
  await page.locator('#run').click();
  const attributeOnly = await (await response).json();
  assert.equal(attributeOnly.complete, true); assert.deepEqual(attributeOnly.plan.conditions, []);
  assert(attributeOnly.findings.every(f => f.status === 'insufficient_info' && f.evaluation.score === 0));
  await expect(page.locator('#grid')).toContainText('Search by preferences');
  await expect(page.locator('.ag-row[row-id]')).toHaveCount(0);
  await expect(page.locator('#status-text')).toHaveText('Enter a preference to find matches.');
  await page.screenshot({ path: '/tmp/qff-preference-only-guidance.png', fullPage: true });
  console.log('PASS: attribute-only search gives preference guidance, zero results and no processing error.');
  assert.deepEqual(errors, []);
  console.log('PASS: Expert agent save/load, independent conditional search, one AI call, condition explanations, Missing Info registration/retry deduplication, desktop/mobile.');
  console.log('PASS: real UI → Expert → Matcher / IDT → disposable Identity Repository; search, grounded follow-up, narrowing, expansion, errors, desktop/mobile, versioned save/reload/reopen, retry deduplication, ownership and no identity writes.');
} finally {
  for (const context of browser?.contexts() ?? []) for (const page of context.pages()) await page.unrouteAll({ behavior: 'ignoreErrors' });
  await browser?.close();
  for (const child of processes.reverse()) { try { process.kill(-child.pid, 'SIGTERM'); } catch {} }
  provider.closeAllConnections(); await new Promise(r => provider.close(r)); await rm(temp, { recursive: true, force: true }); await rm(storageTemp, { recursive: true, force: true });
}
