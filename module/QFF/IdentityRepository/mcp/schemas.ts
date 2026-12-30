import { z } from 'zod';

const id = z.string().min(1).max(200);
const text = z.string().max(200000);
export const kind = z.enum(['interest', 'want', 'value', 'boundary']);
export const profileField = z.enum(['name', 'summary', 'occupation', 'location', 'age', 'gender', 'details']);
const page = { offset: z.number().int().min(0).max(100000).default(0), limit: z.number().int().min(1).max(100).default(25) };
export const inputs = {
  read_profile: z.object({ fields: z.array(profileField).min(1).max(7).default(['name']), ...page }).strict(),
  read_preferences: z.object({ kinds: z.array(kind).min(1).max(4).optional(), want_type: z.enum(['wish', 'goal']).optional(),
    persona: z.string().max(200).optional(), preference_ids: z.array(id).min(1).max(100).optional(), ...page }).strict(),
  read_observations: z.object({ source_type: z.string().min(1).max(200).optional(), input_type: z.string().min(1).max(200).optional(),
    status: z.enum(['received', 'validated', 'incorporated']).optional(), ...page }).strict(),
};
export type ToolName = keyof typeof inputs;
export const toolNames = Object.keys(inputs) as ToolName[];
const evidence = { source_id: id, evidence_text: text };
export const preference = z.object({ ...evidence, preference_id: id, keyword: z.string().min(1).max(6000), definition: text.min(1), kind,
  want_type: z.enum(['wish', 'goal']).optional(), personas: z.array(z.object({ persona: z.string().max(6000), affinity: z.number().min(-1).max(1) }).strict()) }).strict()
  .refine(p => p.want_type === undefined || p.kind === 'want', 'want_type only applies to want');
export const profileEntry = z.object({ ...evidence, field: profileField, value: z.union([z.string(), z.number()]), label: z.string().optional() }).strict();
export const observation = z.object({ ...evidence, input_id: id, input_type: z.string().min(1), content: z.union([z.string(), z.record(z.string(), z.unknown())]),
  context: z.unknown().optional(), source_identity_id: id, source_type: z.string().min(1), created_at: z.string().refine(s => Number.isFinite(Date.parse(s))),
  status: z.enum(['received', 'validated', 'incorporated']), confidence: z.number().min(0).max(1).optional() }).strict();
export const metadata = z.object({ identity_id: id, display_name: z.string(), identity_revision: id, input_revision: id,
  include_profile: z.boolean(), coverage: z.object({ identity: z.number().int().min(0), preference: z.number().int().min(0), observation: z.number().int().min(0) }).strict(), private_topics: z.array(z.string()) }).strict();
const paging = z.object({ offset: z.number().int().min(0), limit: z.number().int().min(1).max(100), total: z.number().int().min(0),
  excluded_by_filters: z.number().int().min(0), has_more: z.boolean(), next_offset: z.number().int().min(0).nullable() }).strict();
export const outputs = {
  read_profile: z.object({ metadata, items: z.array(profileEntry).max(100), page: paging }).strict(),
  read_preferences: z.object({ metadata, items: z.array(preference).max(100), page: paging }).strict(),
  read_observations: z.object({ metadata, items: z.array(observation).max(100), page: paging }).strict(),
};
export type Snapshot = { metadata: z.infer<typeof metadata>; profile: z.infer<typeof profileEntry>[];
  preferences: z.infer<typeof preference>[]; observations: z.infer<typeof observation>[] };
export type ReadSnapshot = () => Promise<Snapshot>;
export function paginate<T>(rows: T[], offset: number, limit: number, available = rows.length) {
  const items = rows.slice(offset, offset + limit), next = offset + items.length;
  return { items, page: { offset, limit, total: rows.length, excluded_by_filters: available - rows.length, has_more: next < rows.length, next_offset: next < rows.length ? next : null } };
}
