import { createHash } from 'node:crypto';
import { ApiError } from './http.ts';
import { EmbeddingFailure, type Embedder } from './provider.ts';
export type Call = (path: string, body?: unknown) => Promise<any>;
const digest = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
export async function refreshPending(repo: Call, identities: Call, provider: Embedder) {
  const status = await repo('/api/v1/index/status');
  if (!Array.isArray(status.jobs)) throw new Error('Invalid index status.');
  const counts = { completed: 0, failed: 0, superseded: 0, generated: 0, reused: 0 };
  for (const job of status.jobs) {
    // Model changes require a forced source reconciliation to issue fresh commit tokens.
    if (job.status === 'complete') continue;
    if (typeof job.identity_id !== 'string' || !/^[a-z0-9_-]{1,120}$/i.test(job.identity_id)) throw new Error('Invalid queued identity.');
    const path = `/api/v1/profiles/${encodeURIComponent(job.identity_id)}/index-source`;
    const read = async () => { try { return await identities(path); } catch (e) { if (e instanceof ApiError && e.status === 404) return null; throw e; } };
    let phase = 'source';
    try {
      const source = await read();
      if ((source?.revision ?? null) !== job.revision) { counts.superseded++; continue; }
      if (source && (source.identity_id !== job.identity_id || !digest(source.revision) || !Array.isArray(source.sources))) throw new Error('Invalid source.');
      phase = 'storage';
      const previous = await repo(`/api/v1/index/embeddings/${encodeURIComponent(job.identity_id)}`);
      const cache = new Map<string, number[]>();
      if (JSON.stringify(previous.model) === JSON.stringify(provider.model)) {
        for (const item of previous.records) if (digest(item.input_hash) && Array.isArray(item.vector) && item.vector.length === provider.model.dimensions && item.vector.every(Number.isFinite)) cache.set(item.input_hash, item.vector);
      }
      phase = 'source';
      const sources = source?.sources || [], missing = new Map<string, string>(), seen = new Set<string>();
      for (const item of sources) {
        if (typeof item.source_id !== 'string' || seen.has(item.source_id) || !digest(item.source_revision) || typeof item.text !== 'string' || !item.text.trim()
          || item.input_hash !== createHash('sha256').update(JSON.stringify(item.text)).digest('hex')) throw new Error('Invalid source input.');
        seen.add(item.source_id);
        if (!cache.has(item.input_hash)) missing.set(item.input_hash, item.text); else counts.reused++;
      }
      phase = 'provider';
      const inputs = [...missing];
      for (let i = 0; i < inputs.length; i += 32) {
        const chunk = inputs.slice(i, i + 32), vectors = await provider.embed(chunk.map(([, text]) => text));
        if (vectors.length !== chunk.length) throw new Error('Incomplete embeddings.');
        chunk.forEach(([key], j) => cache.set(key, vectors[j])); counts.generated += chunk.length;
      }
      phase = 'source';
      if (((await read())?.revision ?? null) !== job.revision) { counts.superseded++; continue; }
      phase = 'storage';
      await repo(`/api/v1/index/jobs/${encodeURIComponent(job.identity_id)}/result`, { token: job.token, revision: job.revision, model: provider.model,
        records: sources.map((s: any) => ({ source_id: s.source_id, source_type: s.source_type, source_revision: s.source_revision, input_hash: s.input_hash, vector: cache.get(s.input_hash) })) });
      counts.completed++;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) { counts.superseded++; continue; }
      counts.failed++;
      await repo(`/api/v1/index/jobs/${encodeURIComponent(job.identity_id)}/failure`, { token: job.token, reason: error instanceof EmbeddingFailure ? error.reason : phase }).catch(() => {});
      if (error instanceof EmbeddingFailure && error.reason === 'provider_auth') break;
    }
  }
  return counts;
}
