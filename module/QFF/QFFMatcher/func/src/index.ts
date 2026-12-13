/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { app, type HttpHandler } from "@azure/functions";
import { MatcherError, parseMatchingRequest } from "./contracts.ts";
import { jsonBody } from "./http.ts";
import { loadCandidateSnapshot } from "./identity-source.ts";
import { matchCandidates } from "./matching.ts";
import { matchingAvailability, matchingProvider } from "./provider.ts";
import { rankCandidates } from './retrieval.ts';

import { matchConditions, scorePolicy, type ConditionPlan } from './conditions.ts';
import { loadExistingQuestions, recordMatchingQuestions } from './missing-info.ts';
const conditionPlans = new Map<string, ConditionPlan>();
let running = false;
function fixtureOnly(handler: HttpHandler): HttpHandler {
  return async (request, context) => {
    try {
      if (process.env.QFF_FIXTURE_MODE !== "1" || process.env.WEBSITE_SITE_NAME) throw new MatcherError(503, "Local fixture mode is required.");
      return { ...await handler(request, context), headers: { "Cache-Control": "no-store" } };
    } catch (error) {
      return { status: error instanceof MatcherError ? error.status : 500, headers: { "Cache-Control": "no-store" },
        jsonBody: { error: error instanceof MatcherError ? error.message : "The matching request failed. Please retry." } };
    }
  };
}
app.http("health", { route: "v1/health", methods: ["GET"], authLevel: "anonymous",
  handler: fixtureOnly(async () => ({ jsonBody: { service: "QFF Matcher", ...matchingAvailability() } })) });
app.http("matchFixtures", { route: "v1/matches", methods: ["POST"], authLevel: "anonymous",
  handler: fixtureOnly(async request => {
    const query = parseMatchingRequest(await jsonBody(request.body, 64 * 1024, 400));
    if (running) throw new MatcherError(409, "A fixture search is already running. Wait for it to finish before starting another.");
    const policy = query.evaluation_mode ? scorePolicy(query.criteria, process.env, query.match_threshold) : undefined;
    const usage: Record<string, number> = {};
    const provider = matchingProvider(process.env, fetch, reported => {
      for (const [key, value] of Object.entries(reported)) usage[key] = (usage[key] ?? 0) + value;
    });
    running = true;
    try {
      const start = performance.now(), metrics: Record<string, number> = { ai_calls: 0, embedding_calls: 0, embedding_query_ms: 0, vector_search_ms: 0, candidate_collection_ms: 0, missing_info_recording_ms: 0 };
      const source = await loadCandidateSnapshot();
      metrics.repository_retrieval_ms = performance.now() - start;
      const snapshot = await rankCandidates(source, query.criteria, process.env, fetch, undefined, metrics);
      metrics.embedding_calls = snapshot.candidates.length ? 1 : 0;
      if (query.evaluation_mode) { const collected = performance.now(); await loadExistingQuestions(snapshot); metrics.candidate_collection_ms += performance.now() - collected; }
      const evaluating = performance.now();
      const counted = { complete: (system: string, input: unknown) => { metrics.ai_calls++; return provider.complete(system, input); } };
      const result = query.evaluation_mode ? await matchConditions(snapshot, query.criteria, counted, policy, conditionPlans) : await matchCandidates(snapshot, query, counted);
      metrics.ai_matching_ms = performance.now() - evaluating;
      if (query.evaluation_mode && query.record_missing_info) { const writing = performance.now(); await recordMatchingQuestions(result); metrics.missing_info_recording_ms = performance.now() - writing; }
      metrics.total_ms = performance.now() - start;
      result.metrics = { ...result.metrics, ...Object.fromEntries(Object.entries(metrics).map(([k, v]) => [k, Math.round(v)])), ...usage };
      return { jsonBody: result };
    } finally { running = false; }
  }),
});
