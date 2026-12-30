import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ReadSnapshot } from './schemas.ts';
import { registerProfile } from './tools/read/read-profile.ts';
import { registerPreferences } from './tools/read/read-preferences.ts';
import { registerObservations } from './tools/read/read-observations.ts';
export function createRepositoryServer(read: ReadSnapshot, research = false) {
  const server = new McpServer({ name: 'identity-repository', version: '0.1.0' });
  registerPreferences(server, read);
  if (!research) { registerProfile(server, read); registerObservations(server, read); }
  return server;
}
