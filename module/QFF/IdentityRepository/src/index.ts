import { repositoryMcpEndpoint } from "./mcp-endpoint.ts";
/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { app, type HttpHandler } from "@azure/functions";
import { resolveContactId, createContact, readContact, readContacts, updateContact, addPreference, createFixtureProfile, deletePreference, deleteProfile, profileIds, readMatchingProfile, readProfile, RequestError, resolveFixtureIdentityId, resolveProfileFolder, updateIdentity, updatePreference } from "./repository.ts";
import { BuddyService } from "./buddy.ts";
import { organizeProfile } from "./profile-organizer.ts";
import { buddyAvailability, openAICompatibleBuddy } from "./buddy-provider.ts";
import { appendTwinEvent } from "./twin-events.ts";
import { readTwinSource } from "./twin-source.ts";

import { registerExpertQuestions, listMissingInfoQuestions, missingInfoView, submitMissingInfo, prepareMissingInfo, organiseMissingInfo, postponeMissingInfo } from "./missing-info.ts";

const buddy = new BuddyService();

app.http("identityMcp", { route: "mcp", methods: ["GET", "POST", "DELETE"], authLevel: "anonymous", handler: fixtureOnly(repositoryMcpEndpoint) });

app.http("twinSource", {
  route: "v1/profiles/{externalId}/twin-source", methods: ["GET"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    return { headers: { "Cache-Control": "no-store" }, jsonBody: await readTwinSource(await resolveProfileFolder(id), id, request.query.get("scope") === "research" ? "research" : request.query.get("include_profile") === "1") };
  }),
});

app.http("missingInfoQuestions", {
  route: "v1/profiles/{externalId}/missing-info/questions", methods: ["GET"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    return { jsonBody: await listMissingInfoQuestions(await resolveProfileFolder(id), id, request.query) };
  }),
});

app.http("missingInfo", {
  route: "v1/profiles/{externalId}/missing-info", methods: ["GET", "POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId), folder = await resolveProfileFolder(id);
    const rewrite = request.method === "POST"
      ? await submitMissingInfo(folder, id, await readJsonBody(request), { complete: (...args) => openAICompatibleBuddy().complete(...args) }) : undefined;
    return { status: rewrite && rewrite.status !== "ready" ? 202 : 200, jsonBody: { ...await missingInfoView(folder, id), ...(rewrite ? { rewrite } : {}) } };
  }),
});
app.http("prepareMissingInfo", {
  route: "v1/profiles/{externalId}/missing-info/prepare", methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    const result = await prepareMissingInfo(await resolveProfileFolder(id), id, { complete: (...args) => openAICompatibleBuddy().complete(...args) });
    return { status: result.status === "ready" ? 200 : 202, jsonBody: result };
  }),
});
app.http("organiseMissingInfo", {
  route: "v1/profiles/{externalId}/missing-info/organise", methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId), folder = await resolveProfileFolder(id);
    await organiseMissingInfo(folder, id, openAICompatibleBuddy(), true);
    return { jsonBody: await missingInfoView(folder, id) };
  }),
});
app.http("postponeMissingInfo", {
  route: "v1/profiles/{externalId}/missing-info/later", methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId), folder = await resolveProfileFolder(id);
    const body = await readJsonBody(request) as { question_ids: string[] };
    return { jsonBody: await postponeMissingInfo(folder, id, body?.question_ids) };
  }),
});

async function readJsonBody(request: Parameters<HttpHandler>[0]) {
  if (!request.body) throw new RequestError(400, "A JSON request body is required.");
  const reader = request.body.getReader();
  const chunks: Buffer[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 64 * 1024) {
      await reader.cancel();
      throw new RequestError(413, "Request body exceeds 64 KiB.");
    }
    chunks.push(Buffer.from(value));
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  }
  catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new RequestError(400, "Invalid JSON request body.");
  }
}

function fixtureOnly(handler: HttpHandler): HttpHandler {
  return async (request, context) => {
    if (process.env.QFF_FIXTURE_MODE !== "1" || process.env.WEBSITE_SITE_NAME) {
      return { status: 503, jsonBody: { error: "Local fixture mode is required." } };
    }
    try {
      return await handler(request, context);
    }
    catch (error) {
      if (error instanceof RequestError) return { status: error.status, jsonBody: { error: error.message, ...(error.fields ? { fields: error.fields } : {}) } };
      context.error(error);
      return { status: 500, jsonBody: { error: "Identity Repository request failed." } };
    }
  };
}

app.http("health", {
  route: "v1/health",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: async () => ({ jsonBody: { service: "Identity Repository" } }),
});

app.http("listProfiles", {
  route: "v1/profiles",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: fixtureOnly(async () => ({ jsonBody: { profile_ids: await profileIds() } })),
});

app.http("readProfile", {
  route: "v1/profiles/{externalId}",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: fixtureOnly(async (request) => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    const folder = await resolveProfileFolder(id);
    if (request.query.get("scope") === "matching") return { jsonBody: await readMatchingProfile(folder, id) };
    return { jsonBody: await readProfile(folder, id) };
  }),
});

app.http("createProfile", {
  route: "v1/profiles",
  methods: ["POST"],
  authLevel: "anonymous",
  handler: fixtureOnly(async (request) => {
    const id = await createFixtureProfile(await readJsonBody(request));
    return { status: 201, jsonBody: { profile_id: id } };
  }),
});

app.http("updatePreference", {
  route: "v1/profiles/{externalId}/preferences/{preferenceId}",
  methods: ["PUT"],
  authLevel: "anonymous",
  handler: fixtureOnly(async (request) => {
    const { externalId, preferenceId } = request.params;
    const identityId = resolveFixtureIdentityId(externalId);
    const folder = await resolveProfileFolder(identityId);
    const input = await readJsonBody(request);
    const revision = await updatePreference(folder, identityId, preferenceId, request.headers.get("if-match"), input);
    return { jsonBody: { revision } };
  }),
});

app.http("addPreference", {
  route: "v1/profiles/{externalId}/preferences", methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    const folder = await resolveProfileFolder(id);
    return { status: 201, jsonBody: await addPreference(folder, id, request.headers.get("if-match"), await readJsonBody(request)) };
  }),
});

app.http("deletePreference", {
  route: "v1/profiles/{externalId}/preferences/{preferenceId}", methods: ["DELETE"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    const folder = await resolveProfileFolder(id);
    return { jsonBody: { revision: await deletePreference(folder, id, request.params.preferenceId!, request.headers.get("if-match")) } };
  }),
});

app.http("updateIdentity", {
  route: "v1/profiles/{externalId}/identity", methods: ["PATCH"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    const folder = await resolveProfileFolder(id);
    return { jsonBody: { identity_revision: await updateIdentity(folder, id, request.headers.get("if-match"), await readJsonBody(request)) } };
  }),
});

app.http("deleteProfile", {
  route: "v1/profiles/{externalId}", methods: ["DELETE"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    await deleteProfile(await resolveProfileFolder(id), id, request.headers.get("if-match"));
    return { status: 204 };
  }),
});

app.http("buddyAvailability", {
  route: "v1/ai-assistance", methods: ["GET"], authLevel: "anonymous",
  handler: fixtureOnly(async () => ({ jsonBody: buddyAvailability() })),
});

app.http("buddyChat", {
  route: "v1/profiles/{externalId}/buddy/messages", methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    const folder = await resolveProfileFolder(id);
    return { jsonBody: await buddy.chat(folder, id, await readJsonBody(request), () => openAICompatibleBuddy()) };
  }),
});

app.http("approveBuddyProposal", {
  route: "v1/profiles/{externalId}/buddy/approvals", methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    const folder = await resolveProfileFolder(id);
    const result = await buddy.approve(folder, id, await readJsonBody(request));
    // Approval is durable even if the subsequent AI analysis is unavailable.
    try { await organiseMissingInfo(folder, id, { complete: (...args) => openAICompatibleBuddy().complete(...args) }); }
    catch { return { jsonBody: { ...result, missing_info_notice: "Saved. Missing Info has not been updated yet." } }; }
    return { jsonBody: result };
  }),
});

app.http("buddyMemory", {
  route: "v1/profiles/{externalId}/buddy/memory", methods: ["GET"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    return { jsonBody: await buddy.memory(await resolveProfileFolder(id), id) };
  }),
});

for (const action of ["review", "archive", "restore"] as const) app.http(`buddyProposal${action}`, {
  route: `v1/profiles/{externalId}/buddy/proposals/{proposalId}/${action}`, methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    const result = await buddy[action](await resolveProfileFolder(id), id, request.params.proposalId!);
    return result ? { jsonBody: result } : { status: 204 };
  }),
});

app.http("deleteBuddyConversation", {
  route: "v1/profiles/{externalId}/buddy/conversations/{conversationId}", methods: ["DELETE"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    await buddy.deleteConversation(await resolveProfileFolder(id), id, request.params.conversationId!, request.headers.get("if-match"));
    return { status: 204 };
  }),
});


app.http("contacts", {
  route: "v1/profiles/{externalId}/contacts", methods: ["GET", "POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    const folder = await resolveProfileFolder(id);
    return request.method === "GET" ? { jsonBody: { contacts: await readContacts(folder, id) } }
      : { status: 201, jsonBody: await createContact(folder, id, await readJsonBody(request)) };
  }),
});

app.http("contact", {
  route: "v1/profiles/{externalId}/contacts/{contactId}", methods: ["GET", "PATCH"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    const folder = await resolveProfileFolder(id);
    const contactId = resolveContactId(request.params.contactId);
    return { jsonBody: request.method === "GET" ? await readContact(folder, id, contactId)
      : await updateContact(folder, id, contactId, request.headers.get("if-match"), await readJsonBody(request)) };
  }),
});

import { dispatchChanges, indexSource, sendChangeBatch } from './index-changes.ts';
app.http('indexSource', { route: 'v1/profiles/{externalId}/index-source', methods: ['GET'], authLevel: 'anonymous',
  handler: fixtureOnly(async request => ({ headers: { 'Cache-Control': 'no-store' }, jsonBody: await indexSource(resolveFixtureIdentityId(request.params.externalId)) })) });
app.http('refreshIndex', { route: 'v1/index/refresh', methods: ['POST'], authLevel: 'anonymous',
  handler: fixtureOnly(async () => ({ jsonBody: await dispatchChanges(sendChangeBatch, undefined, undefined, true) })) });
app.timer('dispatchIndexChanges', { schedule: '0 * * * * *', runOnStartup: false, handler: async (_timer, context) => {
  if (process.env.QFF_INDEX_SYNC_ENABLED !== '1' || process.env.QFF_FIXTURE_MODE !== '1' || process.env.WEBSITE_SITE_NAME) return;
  try { await dispatchChanges(sendChangeBatch); } catch { context.error('Index change delivery failed; the next minute will retry. Check the repository and source data.'); }
} });

app.http("expertMissingInfo", {
  route: "v1/profiles/{externalId}/missing-info/expert", methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    return { jsonBody: await registerExpertQuestions(await resolveProfileFolder(id), id, await readJsonBody(request)) };
  }),
});

app.http("organizeProfile", {
  route: "v1/profiles/{externalId}/buddy/organize", methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    return { jsonBody: await organizeProfile(await resolveProfileFolder(id), id, await readJsonBody(request), () => openAICompatibleBuddy()) };
  }),
});

app.http("appendTwinEvent", {
  route: "v1/profiles/{externalId}/twin-events", methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = resolveFixtureIdentityId(request.params.externalId);
    return { status: 201, jsonBody: await appendTwinEvent(await resolveProfileFolder(id), id, await readJsonBody(request)) };
  }),
});
