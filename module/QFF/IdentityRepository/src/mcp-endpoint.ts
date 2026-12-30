import type { HttpRequest, HttpResponseInit } from '@azure/functions';
import { handleRepositoryMcp } from 'qff-identity-mcp/endpoint';
import { readMcpSnapshot } from './mcp-data.ts';
import { resolveFixtureIdentityId } from './repository.ts';

export async function repositoryMcpEndpoint(request: HttpRequest): Promise<HttpResponseInit> {
  // Fixture context is supplied by the host, not by model-controlled tool arguments.
  const id = resolveFixtureIdentityId(request.query.get('identity_id'));
  const scope = request.query.get('scope');
  if (scope !== 'preview' && scope !== 'research') return { status: 400, jsonBody: { error: 'Use preview or research scope.' } };
  const include = request.query.get('include_profile');
  if (include !== null && include !== '0' && include !== '1') return { status: 400, jsonBody: { error: 'Invalid profile setting.' } };
  const body = ['POST', 'PUT', 'PATCH'].includes(request.method) ? await request.text() : undefined;
  if (body && Buffer.byteLength(body) > 64 * 1024) return { status: 413, jsonBody: { error: 'MCP request too large.' } };
  const input = new Request(request.url, { method: request.method, headers: Object.fromEntries(request.headers), ...(body === undefined ? {} : { body }) });
  const response = await handleRepositoryMcp(input, async () => {
    try { return await readMcpSnapshot(id, scope === 'research' ? 'research' : include === '1'); }
    catch { throw Error('Could not read this fixture data. Check the selected identity and stored records.'); }
  }, scope === 'research');
  return { status: response.status, headers: { ...Object.fromEntries(response.headers), 'Cache-Control': 'no-store' }, body: await response.text() };
}
