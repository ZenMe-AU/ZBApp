import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { inputs, outputs, paginate, type ReadSnapshot } from '../../schemas.ts';
export function registerPreferences(server: McpServer, read: ReadSnapshot) {
  server.registerTool('read_preferences', {
    description: 'Read saved preferences for the selected fixture identity. For an open question about a topic, start WITHOUT kinds/want_type/persona/ID filters: the same topic can be an interest, want, value or boundary. Filters are exact stored-field restrictions, NOT topic search. Never guess preference IDs; use IDs returned by a previous read. Filter only by stored kind, want_type, exact persona or IDs. No semantic category inference. Missing want_type stays unknown. Empty personas and signed affinities must be preserved. An empty filtered result does NOT mean the user has no relevant preference. excluded_by_filters counts omitted records; wants with missing want_type are omitted by goal/wish filters. A filtered or paginated result is not the entire profile; use next_offset for remaining records.',
    inputSchema: inputs.read_preferences, outputSchema: outputs.read_preferences,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, async args => {
    const s = await read();
    const rows = s.preferences.filter(p => (!args.kinds || args.kinds.includes(p.kind)) && (!args.want_type || p.want_type === args.want_type)
      && (args.persona === undefined || p.personas.some(a => a.persona === args.persona)) && (!args.preference_ids || args.preference_ids.includes(p.preference_id)));
    const data = outputs.read_preferences.parse({ metadata: s.metadata, ...paginate(rows, args.offset, args.limit, s.preferences.length) });
    return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
  });
}
