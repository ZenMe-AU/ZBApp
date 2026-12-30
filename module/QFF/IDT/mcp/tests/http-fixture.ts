import { createServer } from 'node:http';
import { handleRepositoryMcp } from 'qff-identity-mcp/endpoint';
import type { Snapshot } from 'qff-identity-mcp/schemas';
export const snapshot = (): Snapshot => ({
  metadata: { identity_id: 'DT', display_name: 'Synthetic', identity_revision: 'r1', input_revision: 'i1', include_profile: false,
    private_topics: [], coverage: { identity: 1, preference: 3, observation: 0 } },
  profile: [{ source_id: 'identity:name', evidence_text: 'Synthetic', field: 'name', value: 'Synthetic' }],
  preferences: [
    { source_id: 'preference:mini', evidence_text: 'Enjoys mini golf.', preference_id: 'mini', keyword: 'Mini golf', definition: 'Enjoys mini golf.', kind: 'interest', personas: [{ persona: '', affinity: 0.8 }] },
    { source_id: 'preference:screen', evidence_text: 'Dislikes screen golf.', preference_id: 'screen', keyword: 'Screen golf', definition: 'Dislikes screen golf.', kind: 'interest', personas: [{ persona: '', affinity: -0.8 }] },
    { source_id: 'preference:want', evidence_text: 'Wants to try hiking.', preference_id: 'want', keyword: 'Hiking', definition: 'Wants to try hiking.', kind: 'want', personas: [] },
  ], observations: [],
});
export async function startFixture(read: () => Snapshot = snapshot) {
  const server = createServer(async (req, res) => {
    try {
      const chunks = []; for await (const c of req) chunks.push(c);
      const url = new URL(req.url!, 'http://localhost');
      const request = new Request(url, { method: req.method, headers: req.headers as Record<string, string>,
        ...(req.method === 'POST' ? { body: Buffer.concat(chunks).toString() } : {}) });
      const response = await handleRepositoryMcp(request, async () => {
        const data = structuredClone(read());
        data.metadata.identity_id = url.searchParams.get('identity_id')!;
        data.metadata.include_profile = url.searchParams.get('include_profile') === '1';
        return data;
      }, url.searchParams.get('scope') === 'research');
      res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
    } catch { res.writeHead(500); res.end(); }
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, close: () => new Promise<void>((r, reject) => { server.close(e => e ? reject(e) : r()); server.closeAllConnections(); }) };
}
