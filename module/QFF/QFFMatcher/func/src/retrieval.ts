import { embeddingProvider, type Embedder } from 'qff-semantic-derivation/provider';
import { MatcherError, record, text, type CandidateSnapshot } from './contracts.ts';
import { jsonBody } from './http.ts';

export async function rankCandidates(snapshot: CandidateSnapshot, criteria: string, env = process.env, fetchFn: typeof fetch = fetch, embedder?: Embedder, metrics?: Record<string, number>): Promise<CandidateSnapshot> {
  if (!snapshot.candidates.length) return snapshot;
  try {
    const base = new URL(env.QFF_REPOSITORY_API_URL || 'http://127.0.0.1:7182');
    if (!['http:', 'https:'].includes(base.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)
      || base.username || base.password || base.search || base.hash) throw new Error('Invalid repository URL');
    const embeddingStarted = performance.now();
    const provider = embedder || await embeddingProvider(env);
    const [vector] = await provider.embed([criteria]);
    if (metrics) metrics.embedding_query_ms = performance.now() - embeddingStarted;
    const vectorStarted = performance.now();
    const response = await fetchFn(new URL('/api/v1/index/search', base), { method: 'POST', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(30000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: provider.model, vector, source_type: 'preference' }) });
    if (!response.ok) { await response.body?.cancel(); throw new Error('Index unavailable'); }
    const data = await jsonBody(response.body, 8 * 1024 * 1024);
    if (!record(data) || !Array.isArray(data.identities)) throw new Error('Invalid ranking');
    const rankings = new Map<string, { distance: number; source_ids: string[] }>();
    for (const row of data.identities) {
      if (!record(row) || !text(row.identity_id) || rankings.has(row.identity_id) || typeof row.distance !== 'number' || !Number.isFinite(row.distance)
        || !Array.isArray(row.source_ids) || !row.source_ids.every(text) || new Set(row.source_ids).size !== row.source_ids.length) throw new Error('Invalid ranking');
      rankings.set(row.identity_id, { distance: row.distance, source_ids: row.source_ids as string[] });
    }
    if (metrics) metrics.vector_search_ms = performance.now() - vectorStarted;
    const collecting = performance.now();
    // Keep every current fixture and its live preferences. Unindexed/stale identities are still assessed.
    // A retrieval cutoff needs recall evaluation and an explicit "not evaluated" UI state before larger datasets.
    // Distance belongs to the nearest indexed source. Ignore stale, now-ineligible hits.
    for (const candidate of snapshot.candidates) {
      const nearest = rankings.get(candidate.identity_id)?.source_ids[0];
      if (!candidate.sources.some(s => s.kind === 'preference' && s.source_id === nearest)) rankings.delete(candidate.identity_id);
    }
    const candidates = snapshot.candidates.map(candidate => {
      const ids = rankings.get(candidate.identity_id)?.source_ids || [];
      const order = new Map(ids.map((id, i) => [id, i]));
      return { ...candidate, sources: [...candidate.sources].sort((a, b) => (order.get(a.source_id) ?? Infinity) - (order.get(b.source_id) ?? Infinity)) };
    }).sort((a, b) => (rankings.get(a.identity_id)?.distance ?? Infinity) - (rankings.get(b.identity_id)?.distance ?? Infinity));
    if (metrics) metrics.candidate_collection_ms = performance.now() - collecting;
    return { ...snapshot, candidates };
  } catch {
    throw new MatcherError(503, 'Semantic search is unavailable. Check QFF Repository and the embedding provider settings, then retry.');
  }
}
