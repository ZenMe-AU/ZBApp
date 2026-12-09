import { createHash } from 'node:crypto';
import { DefaultAzureCredential } from '@azure/identity';
import { boundedJson } from './http.ts';
export class EmbeddingFailure extends Error {
  reason: 'provider' | 'provider_auth' | 'provider_limit';
  constructor(reason: EmbeddingFailure['reason'], message: string) { super(message); this.reason = reason; }
}
export interface Model { name: string; version: string; dimensions: number }
export interface Embedder { model: Model; embed(texts: string[]): Promise<number[][]> }
export async function embeddingProvider(env = process.env, fetchFn: typeof fetch = fetch): Promise<Embedder> {
  const base = new URL(env.EMBEDDING_BASE_URL || '');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (!(base.protocol === 'https:' || local && base.protocol === 'http:') || base.username || base.password || base.search || base.hash) throw new Error('Configure a valid embedding endpoint.');
  const name = env.EMBEDDING_MODEL;
  const dimensions = Number(env.EMBEDDING_DIMENSIONS || 1536);
  if (typeof name !== 'string' || !name.trim() || !Number.isInteger(dimensions) || dimensions < 1 || dimensions > 4096) throw new Error('Configure the embedding model and dimensions.');
  const version = `${env.EMBEDDING_MODEL_VERSION || 'deployment-v1'}@${createHash('sha256').update(base.href).digest('hex').slice(0, 16)}`;
  const model = { name, version, dimensions }, credential = new DefaultAzureCredential();
  return { model, async embed(texts) {
    if (!texts.length || texts.length > 32 || texts.some(text => !text.trim() || text.length > 20000)) throw new Error('Embedding inputs exceed the supported batch limits.');
    let token = env.EMBEDDING_API_KEY;
    if (!token && !local) {
      try { token = (await credential.getToken('https://cognitiveservices.azure.com/.default', { abortSignal: AbortSignal.timeout(15000) })).token; }
      catch { throw new EmbeddingFailure('provider_auth', 'Embedding credentials are unavailable.'); }
    }
    const response = await fetchFn(`${base.href.replace(/\/+$/, '')}/embeddings`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ model: name, input: texts, dimensions, encoding_format: 'float' }),
    });
    if (!response.ok) { await response.body?.cancel(); throw new EmbeddingFailure([401, 403].includes(response.status) ? 'provider_auth' : response.status === 429 ? 'provider_limit' : 'provider', `Embedding provider failed (${response.status}).`); }
    const body = await boundedJson(response);
    if (!Array.isArray(body.data) || body.data.length !== texts.length) throw new Error('Invalid embedding response.');
    const vectors: number[][] = new Array(texts.length), indices = new Set<number>();
    for (const row of body.data) {
      if (!Number.isInteger(row.index) || row.index < 0 || row.index >= texts.length || indices.has(row.index) || !Array.isArray(row.embedding) || row.embedding.length !== dimensions
        || !row.embedding.every((v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e10)) throw new Error('Invalid embedding response.');
      indices.add(row.index); vectors[row.index] = row.embedding;
    }
    return vectors;
  } };
}
