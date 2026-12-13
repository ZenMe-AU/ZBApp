/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { randomUUID } from 'node:crypto';
import { ExpertError, fixtureId, record, text, type ConditionEvaluation, type Evidence, type Finding, type QueryRequest, type ResearchResult, type SearchRequest } from './contracts.ts';
import { jsonBody } from './http.ts';
import { failureReason } from './failure-reasons.ts';

type Service = 'Matcher' | 'IDT';
export type Transport = (service: Service, path: string, body: unknown) => Promise<unknown>;
export function transport(env = process.env, fetchFn: typeof fetch = fetch): Transport {
  return async (service, path, body) => {
    let base: URL;
    try { base = new URL(service === 'Matcher' ? env.QFF_MATCHER_API_URL || 'http://127.0.0.1:7192' : env.QFF_IDT_API_URL || 'http://127.0.0.1:7183'); }
    catch { throw new ExpertError(503, `Configure the ${service} URL in Expert.`); }
    if (!['http:', 'https:'].includes(base.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)
      || base.username || base.password || base.search || base.hash) throw new ExpertError(503, `The fixture ${service} URL must use loopback.`);
    try {
      // shortcut: synchronous fixture research; use durable jobs before large/long-running searches.
      const response = await fetchFn(new URL(path, base), { method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(600000),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) {
        let reason: string | undefined;
        try { const body = await jsonBody(response.body, 16 * 1024); reason = record(body) ? failureReason(service, body.error) || (response.status === 400 && typeof body.error === 'string' && ['Specify one numeric match threshold.', 'Specify a numeric percentage for strong matches, or configure MATCHER_STRONG_MATCH_THRESHOLD.', 'The match threshold must be between 0 and 100 percent.'].includes(body.error) ? body.error : undefined) : undefined; } catch { /* Unrecognised bodies stay private. */ }
        throw new ExpertError(response.status === 409 ? 409 : response.status === 400 && reason ? 400 : 502, response.status === 409 ? `${service} is busy. Wait before retrying.` : reason || `${service} could not complete this request. Check that the service and its AI provider are available.`);
      }
      return await jsonBody(response.body, 8 * 1024 * 1024);
    } catch (error) {
      if (error instanceof ExpertError) throw error;
      throw new ExpertError(502, `${service} could not be reached or timed out. Check the local service and retry.`);
    }
  };
}
function evaluation(v: unknown): ConditionEvaluation | undefined {
  if (v === undefined) return undefined;
  if (!record(v) || ![v.score, v.threshold, v.coverage].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100)
    || !['matched', 'not_matched', 'unknown'].includes(v.required_status as string) || !text(v.explanation, 2000) || !Array.isArray(v.conditions) || v.conditions.length > 12) throw invalid();
  if (!v.conditions.length && (v.score !== 0 || v.coverage !== 0 || v.required_status !== 'unknown')) throw invalid();
  for (const c of v.conditions) {
    if (!record(c) || (c.definition_quote !== undefined && !text(c.definition_quote, 500)) || typeof c.applicable !== 'boolean' || !text(c.id, 40) || !text(c.label, 500) || !text(c.reason, 1000) || !text(c.question, 500) || !text(c.explanation, 1000)
      || !['required', 'optional'].includes(c.requirement as string) || !['matched', 'not_matched', 'unknown'].includes(c.status as string) || !Array.isArray(c.evidence)
      || c.evidence.some(e => !record(e) || !text(e.source_id, 200) || !text(e.quote, 2000))) throw invalid();
  }
  return v as unknown as ConditionEvaluation;
}
const invalid = () => new ExpertError(502, 'The research service returned an invalid response. Previous findings have been kept.');
function details(v: Record<string, unknown>) {
  if (!Array.isArray(v.evidence) || !Array.isArray(v.unknowns) || !v.unknowns.every(x => text(x, 500))) throw invalid();
  const evidence: Evidence[] = v.evidence.map(e => {
    if (!record(e) || !text(e.source_id, 200) || !text(e.quote, 2000)
      || (e.kind !== undefined && !['identity', 'preference', 'observation', 'relation'].includes(e.kind as string))
      || (e.source_identity_id !== undefined && !fixtureId(e.source_identity_id))
      || (e.created_at !== undefined && (!text(e.created_at, 100) || !Number.isFinite(Date.parse(e.created_at))))) throw invalid();
    return { source_id: e.source_id, quote: e.quote, ...(e.kind ? { kind: e.kind as string } : {}),
      ...(e.source_identity_id ? { source_identity_id: e.source_identity_id as string } : {}), ...(e.created_at ? { created_at: e.created_at as string } : {}) };
  });
  if (v.status !== 'insufficient_info' && !evidence.length) throw invalid();
  if (v.status === 'insufficient_info' && !v.unknowns.length) throw invalid();
  return { evidence, unknowns: v.unknowns as string[] };
}
export async function search(request: SearchRequest, call: Transport): Promise<ResearchResult> {
  const raw = await call('Matcher', '/api/v1/matches', request);
  if (!record(raw) || !text(raw.request_id, 200) || raw.criteria !== request.criteria || !text(raw.created_at, 100) || !Number.isFinite(Date.parse(raw.created_at))
    || !Number.isSafeInteger(raw.total_identities) || (raw.total_identities as number) < 0 || !Number.isSafeInteger(raw.evaluated_identities)
    || !Array.isArray(raw.matches) || !Array.isArray(raw.non_matches) || !Array.isArray(raw.insufficient_info) || !Array.isArray(raw.errors)) throw invalid();
  const findings: Finding[] = [], seen = new Set<string>();
  for (const [list, status] of [[raw.matches, 'match'], [raw.non_matches, 'no_match'], [raw.insufficient_info, 'insufficient_info']] as const) {
    for (const v of list) {
      if (!record(v) || !fixtureId(v.identity_id) || seen.has(v.identity_id) || v.status !== status || !text(v.display_name, 200) || !text(v.summary)
        || !text(v.profile_revision, 200)) throw invalid();
      seen.add(v.identity_id);
      findings.push({ identity_id: v.identity_id, display_name: v.display_name, status, summary: v.summary, ...details(v),
        ...(v.evaluation ? { evaluation: evaluation(v.evaluation) } : {}), origin: 'matcher', criteria: request.criteria, revision: v.profile_revision, observed_at: raw.created_at });
    }
  }
  if (findings.length !== raw.evaluated_identities || raw.complete !== (raw.errors.length === 0)) throw invalid();
  for (const v of raw.errors) {
    if (!record(v) || !fixtureId(v.identity_id) || seen.has(v.identity_id)) throw invalid();
    seen.add(v.identity_id);
    findings.push({ identity_id: v.identity_id, display_name: v.identity_id, status: 'error', origin: 'matcher', criteria: request.criteria,
      summary: failureReason('Matcher', v.message) || 'Matcher could not evaluate this identity; no detailed reason was supplied. Retry the search.', evidence: [], unknowns: [], observed_at: raw.created_at });
  }
  if (findings.length !== raw.total_identities) throw invalid();
  if (raw.metrics !== undefined && (!record(raw.metrics) || Object.values(raw.metrics).some(n => typeof n !== 'number' || !Number.isFinite(n) || n < 0))) throw invalid();
  if (raw.warnings !== undefined && (!Array.isArray(raw.warnings) || !raw.warnings.every(x => text(x, 1000)))) throw invalid();
  if (raw.plan !== undefined && (!record(raw.plan) || !text(raw.plan.target, 1000) || !text(raw.plan.interpretation, 2000) || (raw.plan.conditions !== undefined && !Array.isArray(raw.plan.conditions)))) throw invalid();
  return { request_id: raw.request_id, complete: raw.complete as boolean, total_identities: raw.total_identities as number, findings,
    ...(raw.metrics ? { metrics: raw.metrics as Record<string, number> } : {}), ...(raw.warnings ? { warnings: raw.warnings as string[] } : {}),
    ...(raw.plan ? { plan: raw.plan as ResearchResult['plan'] } : {}) };
}
export async function queryTwins(request: QueryRequest, call: Transport): Promise<ResearchResult> {
  const findings: Finding[] = new Array(request.identity_ids.length);
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const i = cursor++;
      if (i >= request.identity_ids.length) return;
      const id = request.identity_ids[i];
      const base = { identity_id: id, origin: 'idt' as const, criteria: request.criteria, question: request.question, observed_at: new Date().toISOString() };
      try {
        const v = await call('IDT', `/api/v1/twin/${encodeURIComponent(id)}/research`, { criteria: request.criteria, question: request.question });
        if (!record(v) || v.identity_id !== id || !text(v.display_name, 200) || !['match', 'no_match', 'insufficient_info'].includes(v.status as string)
          || !text(v.reply) || !text(v.identity_revision, 200) || !text(v.input_revision, 200) || !text(v.computed_at, 100) || !Number.isFinite(Date.parse(v.computed_at))) throw invalid();
        findings[i] = { ...base, display_name: v.display_name, status: v.status as Finding['status'], summary: v.reply, ...details(v),
          revision: v.identity_revision, input_revision: v.input_revision, observed_at: v.computed_at };
      } catch (error) {
        findings[i] = { ...base, display_name: id, status: 'error', summary: error instanceof ExpertError ? error.message : 'The digital twin could not complete this question. Retry or clarify it.', evidence: [], unknowns: [] };
      }
    }
  };
  await Promise.all([worker(), worker()]);
  return { request_id: randomUUID(), complete: findings.every(f => f.status !== 'error'), total_identities: findings.length, findings };
}
