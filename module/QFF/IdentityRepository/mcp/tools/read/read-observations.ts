import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { inputs, outputs, paginate, type ReadSnapshot } from '../../schemas.ts';
export function registerObservations(server: McpServer, read: ReadSnapshot) {
  server.registerTool('read_observations', {
    description: 'Read external reports, not confirmed preferences. Filter by exact stored source_type, input_type or status. Rejected and superseded reports are excluded. No file means no observations. Preserve provenance and do not infer liking from enquiries. Follow pagination before asserting absence.',
    inputSchema: inputs.read_observations, outputSchema: outputs.read_observations,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, async args => {
    const s = await read();
    const rows = s.observations.filter(o => (!args.source_type || o.source_type === args.source_type) && (!args.input_type || o.input_type === args.input_type) && (!args.status || o.status === args.status));
    const data = outputs.read_observations.parse({ metadata: s.metadata, ...paginate(rows, args.offset, args.limit, s.observations.length) });
    return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
  });
}
