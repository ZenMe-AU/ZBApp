import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { inputs, outputs, paginate, type ReadSnapshot } from '../../schemas.ts';
export function registerProfile(server: McpServer, read: ReadSnapshot) {
  server.registerTool('read_profile', {
    description: 'Read selected saved profile fields. Name is available; other fields require the host profile-details setting. No contact profiles. Missing fields are omitted, never inferred. Request only fields relevant to the question. Pagination applies to detail entries.',
    inputSchema: inputs.read_profile, outputSchema: outputs.read_profile,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, async args => {
    const s = await read();
    if (!s.metadata.include_profile && args.fields.some(f => f !== 'name')) throw Error('Profile details are not included in this request');
    const data = outputs.read_profile.parse({ metadata: s.metadata, ...paginate(s.profile.filter(p => args.fields.includes(p.field)), args.offset, args.limit, s.profile.length) });
    return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
  });
}
