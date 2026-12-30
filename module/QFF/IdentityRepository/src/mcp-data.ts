import { metadata, profileEntry, preference, observation, type Snapshot } from 'qff-identity-mcp/schemas';
import { readTwinSnapshot } from './twin-source.ts';
import { resolveProfileFolder } from './repository.ts';

// Reuse the REST reader's validated snapshot and filtering, without another HTTP call.
export async function readMcpSnapshot(id: string, scope: boolean | 'research', root?: string): Promise<Snapshot> {
  const raw = await readTwinSnapshot(await resolveProfileFolder(id, root), id, scope);
  const { sources, ...meta } = raw.context;
  const identity = raw.identity as Record<string, unknown>;
  return {
    metadata: metadata.parse({ ...meta, coverage: { identity: sources.filter(s => s.kind === "identity").length,
      preference: sources.filter(s => s.kind === "preference").length, observation: sources.filter(s => s.kind === "observation").length } }),
    profile: sources.filter(s => s.kind === 'identity').map(s => {
      const field = s.id.startsWith('identity:detail:') ? 'details' : s.id.slice('identity:'.length);
      const detail = field === 'details' ? (identity.details as { label: string; value: string }[])[Number(s.id.split(':').at(-1))] : undefined;
      return profileEntry.parse({ source_id: s.id, evidence_text: s.text, field,
        value: detail ? detail.value : identity[field], ...(detail ? { label: detail.label } : {}) });
    }),
    preferences: raw.preferences.map(p => {
      const s = sources.find(s => s.id === `preference:${p.preference_id}`)!;
      return preference.parse({ source_id: s.id, evidence_text: s.text, preference_id: p.preference_id,
        keyword: p.keyword, definition: p.definition, kind: p.kind, ...(p.want_type === undefined ? {} : { want_type: p.want_type }),
        personas: p.personas.map(a => ({ persona: a.persona, affinity: a.affinity })) });
    }),
    observations: raw.observations.map(o => {
      const s = sources.find(s => s.id === `input:${o.input_id}`)!;
      return observation.parse({ source_id: s.id, evidence_text: s.text, input_id: o.input_id, input_type: o.input_type, content: o.content,
        ...(o.context === undefined ? {} : { context: o.context }), source_identity_id: o.source_identity_id, source_type: o.source_type,
        created_at: o.created_at, status: o.status, ...(o.confidence === undefined ? {} : { confidence: o.confidence }) });
    }),
  };
}
