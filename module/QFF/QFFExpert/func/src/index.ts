/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { app, type HttpHandler } from '@azure/functions';
import { ExpertError, parseQuery, parseSearch } from './contracts.ts';
import { jsonBody } from './http.ts';
import { queryTwins, search, transport } from './research.ts';
let running = false;
function fixtureOnly(handler: HttpHandler): HttpHandler {
  return async (request, context) => {
    try {
      if (process.env.QFF_FIXTURE_MODE !== '1' || process.env.WEBSITE_SITE_NAME) throw new ExpertError(503, 'Local fixture mode is required.');
      return { ...await handler(request, context), headers: { 'Cache-Control': 'no-store' } };
    } catch (error) {
      return { status: error instanceof ExpertError ? error.status : 500, headers: { 'Cache-Control': 'no-store' },
        jsonBody: { error: error instanceof ExpertError ? error.message : 'Expert could not complete the request. Previous findings have been kept.' } };
    }
  };
}
app.http('health', { route: 'v1/health', methods: ['GET'], authLevel: 'anonymous', handler: fixtureOnly(async () => ({ jsonBody: { service: 'QFF Expert' } })) });
for (const operation of ['search', 'query'] as const) {
  app.http(operation, { route: `v1/research/${operation}`, methods: ['POST'], authLevel: 'anonymous', handler: fixtureOnly(async request => {
    const raw = await jsonBody(request.body, 256 * 1024, 400);
    const task = operation === 'search' ? () => search(parseSearch(raw), transport()) : () => queryTwins(parseQuery(raw), transport());
    if (running) throw new ExpertError(409, 'Research is already running. Wait before starting another request.');
    running = true;
    try { return { jsonBody: await task() }; } finally { running = false; }
  }) });
}

import { listResearch, openResearch, parseSave, resultStorage, saveResearch } from './saved-research.ts';
app.http('savedResearch', { route: 'v1/research/saved', methods: ['GET', 'POST'], authLevel: 'anonymous', handler: fixtureOnly(async request => {
  if (request.method === 'GET') return { jsonBody: { definitions: await listResearch() } };
  const input = parseSave(await jsonBody(request.body, 8 * 1024 * 1024, 400));
  return { jsonBody: await saveResearch(input, resultStorage()) };
}) });
app.http('openResearch', { route: 'v1/research/saved/{definitionId}', methods: ['GET'], authLevel: 'anonymous', handler: fixtureOnly(async request => ({
  jsonBody: await openResearch(request.params.definitionId || '', request.query.get('snapshot_id') || undefined, resultStorage()),
})) });

import { listAgents, openAgent, saveAgent, deleteAgent } from './agents.ts';
app.http('expertAgents', { route: 'v1/experts', methods: ['GET', 'POST'], authLevel: 'anonymous', handler: fixtureOnly(async request => ({
  jsonBody: request.method === 'GET' ? { agents: await listAgents() } : await saveAgent(await jsonBody(request.body, 64 * 1024, 400)),
})) });
app.http('expertSearch', { route: 'v1/experts/search', methods: ['POST'], authLevel: 'anonymous', handler: fixtureOnly(async request => {
  const query = parseSearch(await jsonBody(request.body, 64 * 1024, 400));
  if (running) throw new ExpertError(409, 'A search is already running. Wait before starting another.');
  running = true;
  // Independent Expert execution. The common Matcher adapter is also used by Research.
  try { return { jsonBody: await search({ ...query, evaluation_mode: 'conditions', record_missing_info: true }, transport()) }; }
  finally { running = false; }
}) });
app.http('openExpert', { route: 'v1/experts/{expertId}', methods: ['GET', 'DELETE'], authLevel: 'anonymous', handler: fixtureOnly(async request => {
  const id = request.params.expertId || '';
  if (request.method === 'GET') return { jsonBody: await openAgent(id) };
  const body = await jsonBody(request.body, 4096, 400);
  return { jsonBody: await deleteAgent(id, (body as { expected_revision?: unknown } | null)?.expected_revision) };
}) });
