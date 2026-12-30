import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { inputs, outputs, type ToolName } from 'qff-identity-mcp/schemas';

export type Source = { id: string; kind: 'identity' | 'preference' | 'observation'; text: string;
  research_kind?: 'interest' | 'goal' | 'wish'; source_identity_id?: string; source_type?: string;
  created_at?: string; status?: string; confidence?: number };
export type Retrieval = { tool: string; filters: unknown; page: { has_more: boolean; total: number; next_offset: number | null } };
export type Context = { source_coverage?: { identity: number; preference: number; observation: number }; identity_id: string; display_name: string; identity_revision: string; input_revision: string;
  include_profile: boolean; private_topics: string[]; sources: Source[]; retrieval?: Retrieval[] };

export async function connectRepository(id: string, scope: boolean | 'research', signal: AbortSignal, env = process.env) {
  if (!/^[a-z0-9_-]{1,120}$/i.test(id)) throw Error('Invalid fixture identity');
  const base = new URL(env.QFF_IDENTITY_API_URL || 'http://127.0.0.1:7181');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) || !['http:', 'https:'].includes(base.protocol)
    || base.username || base.password || base.search || base.hash) throw Error('Fixture Repository must use loopback');
  const url = new URL('/api/mcp', base);
  url.searchParams.set('identity_id', id); url.searchParams.set('scope', scope === 'research' ? 'research' : 'preview');
  url.searchParams.set('include_profile', scope === true ? '1' : '0');
  const client = new Client({ name: 'idt-repository-client', version: '0.1.0' });
  const transport = new StreamableHTTPClientTransport(url, { requestInit: { redirect: 'error', signal } });
  try { await client.connect(transport, { signal }); }
  catch (error) { await client.close(); throw error; }
  return { client, close: () => client.close() };
}

export async function readTool(client: Client, name: ToolName, args: unknown, signal: AbortSignal) {
  const parsed = inputs[name].parse(args);
  const response = await client.callTool({ name, arguments: parsed }, undefined, { signal });
  if (response.isError) throw Error('Repository read tool failed');
  const data = outputs[name].parse(response.structuredContent);
  if (data.page.has_more !== (data.page.next_offset !== null)) throw Error('Invalid pagination');
  const sources: Source[] = data.items.map(item => {
    const base = { id: item.source_id, text: item.evidence_text };
    if ('preference_id' in item) return { ...base, kind: 'preference',
      ...(item.kind === 'interest' ? { research_kind: 'interest' as const } : item.kind === 'want' && item.want_type ? { research_kind: item.want_type } : {}) };
    if ('input_id' in item) return { ...base, kind: 'observation', source_identity_id: item.source_identity_id, source_type: item.source_type,
      created_at: item.created_at, status: item.status, ...(item.confidence === undefined ? {} : { confidence: item.confidence }) };
    return { ...base, kind: 'identity' };
  });
  return { data, sources, args: parsed };
}

// Only metadata/name is read up front; full answer evidence is fetched through AI tools.
export async function loadRepositoryContext(id: string, scope: boolean | 'research', env = process.env): Promise<Context> {
  const signal = AbortSignal.timeout(10000), session = await connectRepository(id, scope, signal, env);
  try {
    const name = scope === 'research' ? 'read_preferences' : 'read_profile';
    const result = await readTool(session.client, name, scope === 'research' ? { limit: 1 } : { fields: ['name'] }, signal);
    if (result.data.metadata.identity_id !== id || result.data.metadata.include_profile !== (scope === true)) throw Error('Invalid Repository scope');
    const { coverage, ...metadata } = result.data.metadata;
    return { ...metadata, source_coverage: coverage, sources: [], retrieval: [] };
  } finally { await session.close(); }
}
