/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { app } from "@azure/functions";
import { openDataset } from "./repository.ts";

app.http("readCatalogue", {
  route: "v1/catalogue",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: async (_request, context) => {
    if (process.env.QFF_FIXTURE_MODE !== "1" || process.env.WEBSITE_SITE_NAME) {
      return { status: 503, jsonBody: { error: "Local fixture mode is required." } };
    }
    try {
      const db = await openDataset();
      const catalogue = await db.openTable("catalogue");
      const concepts = await db.openTable("concepts");
      const [version] = await catalogue.query().limit(1).toArray();
      if (!version) throw new Error("Missing catalogue version.");
      const rows = await concepts.query().limit(101).toArray();
      return {
        jsonBody: {
          version: version.version,
          concepts: rows.slice(0, 100).map(row => row.toJSON()),
          truncated: rows.length > 100,
          // Phase 1 never refreshes derived data.
          derived_data_stale: true,
        },
      };
    }
    catch (error) {
      context.error(error);
      return { status: 500, jsonBody: { error: "QFF Repository request failed." } };
    }
  },
});

// Research snapshots are separate from the existing canonical-model runs table.
import { readSnapshot, writeSnapshot, ResearchStorageError } from './expert-results.ts';
import { jsonBody } from './research-http.ts';
app.http('researchSnapshots', {
  route: 'v1/expert/snapshots/{snapshotId}', methods: ['GET', 'PUT'], authLevel: 'anonymous',
  handler: async request => {
    const headers = { 'Cache-Control': 'no-store' };
    if (process.env.QFF_FIXTURE_MODE !== '1' || process.env.WEBSITE_SITE_NAME) return { status: 503, headers, jsonBody: { error: 'Local fixture mode is required.' } };
    try {
      const id = request.params.snapshotId || '';
      return { headers, jsonBody: request.method === 'GET' ? await readSnapshot(id) : await writeSnapshot(id, await jsonBody(request.body, 8 * 1024 * 1024, 400)) };
    } catch (error) {
      return { status: error instanceof ResearchStorageError ? error.status : 500, headers,
        jsonBody: { error: error instanceof ResearchStorageError ? error.message : 'Research storage is unavailable. Your current results have not been cleared.' } };
    }
  },
});
app.http('health', { route: 'v1/health', methods: ['GET'], authLevel: 'anonymous', handler: async () =>
  process.env.QFF_FIXTURE_MODE === '1' && !process.env.WEBSITE_SITE_NAME
    ? { jsonBody: { service: 'QFF Repository' } }
    : { status: 503, jsonBody: { error: 'Local fixture mode is required.' } },
});

import { acceptChanges, commitEmbeddings, failRefresh, indexStatus, readEmbeddings, searchEmbeddings } from './embedding-index.ts';
for (const [name, route, methods, action] of [
  ['indexChanges', 'v1/index/changes', ['POST'], async (r: import('@azure/functions').HttpRequest) => acceptChanges(await jsonBody(r.body, 2 * 1024 * 1024, 400))],
  ['indexStatus', 'v1/index/status', ['GET'], async () => indexStatus()],
  ['indexSearch', 'v1/index/search', ['POST'], async (r: import('@azure/functions').HttpRequest) => searchEmbeddings(await jsonBody(r.body, 256 * 1024, 400))],
  ['indexEmbeddings', 'v1/index/embeddings/{identityId}', ['GET'], async (r: import('@azure/functions').HttpRequest) => readEmbeddings(r.params.identityId || '')],
  ['indexCommit', 'v1/index/jobs/{identityId}/result', ['POST'], async (r: import('@azure/functions').HttpRequest) => commitEmbeddings(r.params.identityId || '', await jsonBody(r.body, 32 * 1024 * 1024, 400))],
  ['indexFailure', 'v1/index/jobs/{identityId}/failure', ['POST'], async (r: import('@azure/functions').HttpRequest) => failRefresh(r.params.identityId || '', await jsonBody(r.body, 4096, 400))],
] as const) {
  app.http(name, { route, methods: [...methods], authLevel: 'anonymous', handler: async request => {
    const headers = { 'Cache-Control': 'no-store' };
    if (process.env.QFF_FIXTURE_MODE !== '1' || process.env.WEBSITE_SITE_NAME) return { status: 503, headers, jsonBody: { error: 'Local fixture mode is required.' } };
    try { return { headers, jsonBody: await action(request) }; }
    catch (error) { return { status: error instanceof ResearchStorageError ? error.status : 500, headers, jsonBody: { error: error instanceof ResearchStorageError ? error.message : 'Embedding index is unavailable. Pending work has been retained.' } }; }
  } });
}

import { listExperts, readExpert, saveExpert, deleteExpert, importExpert, seedDemoExperts } from './expert-configurations.ts';
let demoReady: Promise<void> | undefined;
for (const [name, route, methods, action] of [
  ['expertConfigurations', 'v1/expert/configurations', ['GET', 'POST'], async (r: import('@azure/functions').HttpRequest) => r.method === 'GET' ? { agents: await listExperts() } : saveExpert(await jsonBody(r.body, 64 * 1024, 400))],
  ['importExpertConfiguration', 'v1/expert/configurations/import', ['POST'], async (r: import('@azure/functions').HttpRequest) => importExpert(await jsonBody(r.body, 64 * 1024, 400))],
  ['expertConfiguration', 'v1/expert/configurations/{expertId}', ['GET', 'DELETE'], async (r: import('@azure/functions').HttpRequest) => {
    const id = r.params.expertId || '';
    if (r.method === 'GET') return readExpert(id);
    const body = await jsonBody(r.body, 4096, 400);
    return deleteExpert(id, (body as { expected_revision?: unknown } | null)?.expected_revision);
  }],
] as const) {
  app.http(name, { route, methods: [...methods], authLevel: 'anonymous', handler: async (request, context) => {
    const headers = { 'Cache-Control': 'no-store' };
    if (process.env.QFF_FIXTURE_MODE !== '1' || process.env.WEBSITE_SITE_NAME) return { status: 503, headers, jsonBody: { error: 'Local fixture mode is required.' } };
    try {
      // Leave explicitly isolated datasets (including integration tests) under their owner's control.
      if (!process.env.QFF_DATASET_PATH) {
        demoReady ??= seedDemoExperts().catch(error => { demoReady = undefined; throw error; });
        await demoReady;
      }
      return { headers, jsonBody: await action(request) };
    }
    catch (error) {
      context.error(error);
      return { status: error instanceof ResearchStorageError ? error.status : 500, headers, jsonBody: { error: error instanceof ResearchStorageError ? error.message : 'Expert storage is unavailable. Please retry.' } };
    }
  } });
}
