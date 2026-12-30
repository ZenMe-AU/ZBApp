import { progressStream } from "./progress-stream.ts";
import type { TwinProgress } from "./contracts.ts";
import { withHistory } from "./events.ts";
/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { app, type HttpHandler } from "@azure/functions";
import { fixtureId, fixtureMode, jsonBody, TwinError } from "./http.ts";
import { answerTwin, loadTwin, parseQuery, twinView } from "./twin.ts";
import { twinProvider } from "./provider.ts";
import { parseResearchQuery, researchTwin } from "./research.ts";

app.setup({ enableHttpStream: true });
const pending = new Set<string>();
function fixtureOnly(handler: HttpHandler): HttpHandler {
  return async (request, context) => {
    try {
      fixtureMode();
      const result = await handler(request, context);
      return { ...result, headers: { ...result.headers, "Cache-Control": "no-store" } };
    } catch (error) {
      // Never log provider payloads, source records or credentials.
      return { status: error instanceof TwinError ? error.status : 500,
        headers: { "Cache-Control": "no-store" }, jsonBody: { error: error instanceof TwinError ? error.message : "The digital twin request failed. Please retry." } };
    }
  };
}
app.http("health", { route: "v1/health", methods: ["GET"], authLevel: "anonymous", handler: fixtureOnly(async () => ({ jsonBody: { service: "IDT" } })) });
app.http("twin", {
  route: "v1/twin/{identityId}", methods: ["GET"], authLevel: "anonymous",
  handler: fixtureOnly(async request => ({ jsonBody: twinView(await loadTwin(fixtureId(request.params.identityId), request.query.get("include_profile") === "1")) })),
});
app.http("twinQuery", {
  route: "v1/twin/{identityId}/query", methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = fixtureId(request.params.identityId);
    const query = parseQuery(await jsonBody(request.body, 64 * 1024, 400));
    if (pending.has(id)) throw new TwinError(409, "This digital twin is already responding. Wait before retrying.");
    pending.add(id);
    const run = async (emit: (event: TwinProgress) => void = () => {}) => {
      try {
        emit({ stage: "loading" });
        return await withHistory(id, "preview", query.message, async notes =>
          answerTwin(await loadTwin(id, query.include_profile), query, twinProvider(process.env, fetch, undefined, emit), process.env, notes), { eventId: query.request_id });
      } finally { pending.delete(id); }
    };
    if (request.headers.get("accept")?.includes("application/x-ndjson")) {
      return { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" }, body: progressStream(run) };
    }
    return { jsonBody: await run() };
  }),
});
app.http("twinResearch", {
  route: "v1/twin/{identityId}/research", methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const id = fixtureId(request.params.identityId);
    const query = parseResearchQuery(await jsonBody(request.body, 64 * 1024, 400));
    if (pending.has(id)) throw new TwinError(409, "This digital twin is already responding. Wait before retrying.");
    pending.add(id);
    try { return { jsonBody: await withHistory(id, "research", query.question, async notes => researchTwin(await loadTwin(id, "research"), query, twinProvider(), notes), { eventId: query.request_id }) }; }
    finally { pending.delete(id); }
  }),
});
