import { createHash } from 'node:crypto';
import { MatcherError, record, type MatchingResult, type CandidateSnapshot } from './contracts.ts';
import { jsonBody } from './http.ts';
function baseUrl(env: NodeJS.ProcessEnv) {
  const url = new URL(env.QFF_IDENTITY_API_URL || 'http://127.0.0.1:7181');
  if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password || url.search || url.hash) throw new MatcherError(503, 'The fixture Identity Repository URL must use loopback.');
  return url;
}
export async function loadExistingQuestions(snapshot: CandidateSnapshot, env = process.env, fetchFn: typeof fetch = fetch) {
  const base = baseUrl(env);
  // Question wording is only deduplication context, never evidence for an answer.
  await Promise.all(snapshot.candidates.map(async c => {
    try {
      const response = await fetchFn(new URL(`/api/v1/profiles/${encodeURIComponent(c.identity_id)}/missing-info/questions?status=all&limit=100`, base), { redirect: 'error', signal: AbortSignal.timeout(5000) });
      if (!response.ok) { await response.body?.cancel(); return; }
      const data = await jsonBody(response.body, 512 * 1024);
      if (record(data) && Array.isArray(data.rows)) c.existing_questions = data.rows.filter(r => record(r) && typeof r.question === 'string').map(r => r.question);
    } catch { /* Registration still performs authoritative deduplication if optional context is unavailable. */ }
  }));
}
export async function recordMatchingQuestions(result: MatchingResult, env = process.env, fetchFn: typeof fetch = fetch) {
  const base = baseUrl(env), definition_hash = createHash('sha256').update(result.criteria).digest('hex');
  result.warnings ??= [];
  for (const row of [...result.matches, ...result.insufficient_info]) {
    const evaluation = row.evaluation;
    if (!evaluation || evaluation.required_status === 'not_matched') continue;
    // Unknown is unresolved, not disqualified. Keep questions even for sparse profiles;
    // only confirmed matches enter the default results list.
    const questions = evaluation.conditions.filter(c => c.applicable && c.status === 'unknown').map(c => ({ question: c.question, condition: c.label, reason: c.explanation, priority: c.requirement === 'required' ? 2 : 1 }));
    if (!questions.length) continue;
    try {
      const response = await fetchFn(new URL(`/api/v1/profiles/${encodeURIComponent(row.identity_id)}/missing-info/expert`, base), { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ definition_hash, questions }) });
      if (!response.ok) { await response.body?.cancel(); throw new Error(); }
      await response.body?.cancel();
    } catch { result.warnings.push(`${row.identity_id}: Matching completed, but Missing Info could not be saved. Retry the search; existing questions will not be duplicated.`); }
  }
}
