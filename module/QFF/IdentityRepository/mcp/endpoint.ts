import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createRepositoryServer } from './server.ts';
import type { ReadSnapshot } from './schemas.ts';
// Stateless JSON transport: no server-side session map and no extra HTTP service.
export async function handleRepositoryMcp(request: Request, read: ReadSnapshot, research = false) {
  const server = createRepositoryServer(read, research);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    // Consume before cleanup: do not close a transport with an unread response.
    const body = await response.arrayBuffer();
    return new Response(response.status === 204 ? null : body, { status: response.status, headers: response.headers });
  } finally { await server.close(); }
}
