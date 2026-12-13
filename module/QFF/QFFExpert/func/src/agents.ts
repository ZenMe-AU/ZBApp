import { ExpertError, record, text } from './contracts.ts';
import { jsonBody } from './http.ts';
import { listLegacyAgents, legacyAgentsRoot, type ExpertAgent } from './legacy-agents.ts';
export type { ExpertAgent } from './legacy-agents.ts';
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
export type ExpertStorageCall = (method: 'GET' | 'POST' | 'DELETE', suffix: string, body?: unknown) => Promise<unknown>;
export function expertStorage(env = process.env, fetchFn: typeof fetch = fetch): ExpertStorageCall {
  return async (method, suffix, body) => {
    let base: URL;
    try { base = new URL(env.QFF_REPOSITORY_API_URL || 'http://127.0.0.1:7182'); } catch { throw new ExpertError(503, 'Configure QFF Repository in Expert.'); }
    if (!['http:', 'https:'].includes(base.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.username || base.password || base.search || base.hash) throw new ExpertError(503, 'The fixture QFF Repository URL must use loopback.');
    try {
      const response = await fetchFn(new URL(`/api/v1/expert/configurations${suffix}`, base), { method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30000), headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const data = await jsonBody(response.body, 8 * 1024 * 1024);
      if (!response.ok) throw new ExpertError([400, 404, 409, 413].includes(response.status) ? response.status : 502, record(data) && typeof data.error === 'string' ? data.error : 'QFF Repository could not save or load this Expert.');
      return data;
    } catch (error) { if (error instanceof ExpertError) throw error; throw new ExpertError(502, 'QFF Repository could not be reached. Your current Expert has been kept; please retry.'); }
  };
}
function configuration(value: unknown): ExpertAgent {
  if (!record(value) || value.version !== 1 || !uuid(value.expert_id) || !text(value.name, 120) || !text(value.definition) || !Number.isSafeInteger(value.revision) || (value.revision as number) < 1 || typeof value.created_at !== 'string' || !Number.isFinite(Date.parse(value.created_at)) || typeof value.updated_at !== 'string' || !Number.isFinite(Date.parse(value.updated_at)) || !Number.isInteger(value.match_threshold) || (value.match_threshold as number) < 0 || (value.match_threshold as number) > 100) throw new ExpertError(502, 'QFF Repository returned an invalid Expert configuration.');
  return value as unknown as ExpertAgent;
}
export function createExpertStore(call = expertStorage(), folder = legacyAgentsRoot()) {
  let migration: Promise<void> | undefined;
  const migrate = () => migration ??= (async () => {
    // Validate all source files first. Keep originals as backups; DB entries always win on retries.
    const legacy = await listLegacyAgents(folder);
    for (const expert of legacy) {
      const result = await call('POST', '/import', expert);
      if (!record(result) || typeof result.imported !== 'boolean') throw new ExpertError(502, 'QFF Repository did not confirm Expert migration. Source files are unchanged.');
    }
  })().catch(error => { migration = undefined; throw error; });
  return {
    async listAgents() {
      await migrate(); const result = await call('GET', '');
      if (!record(result) || !Array.isArray(result.agents)) throw new ExpertError(502, 'QFF Repository returned an invalid Expert list.');
      return result.agents.map(configuration);
    },
    async openAgent(id: string) { if (!uuid(id)) throw new ExpertError(400, 'Invalid Expert ID.'); await migrate(); const saved = configuration(await call('GET', `/${id}`)); if (saved.expert_id !== id) throw new ExpertError(502, 'QFF Repository returned a different Expert.'); return saved; },
    async saveAgent(input: unknown) { await migrate(); const saved = configuration(await call('POST', '', input)); if (!record(input) || saved.expert_id !== input.expert_id) throw new ExpertError(502, 'QFF Repository returned a different Expert.'); return saved; },
    async deleteAgent(id: string, expected_revision: unknown) {
      if (!uuid(id)) throw new ExpertError(400, 'Invalid Expert ID.'); await migrate();
      const result = await call('DELETE', `/${id}`, { expected_revision });
      if (!record(result) || result.deleted !== true) throw new ExpertError(502, 'QFF Repository did not confirm deletion.');
      return { deleted: true };
    },
  };
}
export const { listAgents, openAgent, saveAgent, deleteAgent } = createExpertStore();
