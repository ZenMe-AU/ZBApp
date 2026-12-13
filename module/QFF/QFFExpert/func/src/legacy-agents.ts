import { readFile, readdir, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExpertError, record, text } from './contracts.ts';
export interface ExpertAgent { version: 1; expert_id: string; name: string; expert_type?: string; match_threshold?: number; definition: string; revision: number; created_at: string; updated_at: string }
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
export const legacyAgentsRoot = () => process.env.QFF_EXPERT_AGENTS_ROOT || fileURLToPath(new URL('../.data/agents/', import.meta.url));
function fields(v: unknown): v is Record<string, unknown> & Pick<ExpertAgent, 'name' | 'definition'> {
  return record(v) && text(v.name, 120) && text(v.definition) && (v.expert_type === undefined || text(v.expert_type, 120));
}
export async function readLegacyAgent(id: string, folder = legacyAgentsRoot()): Promise<ExpertAgent> {
  if (!uuid(id)) throw new ExpertError(400, 'Invalid Expert ID.');
  try {
    const path = join(folder, `${id}.json`), stat = await lstat(path);
    if (!stat.isFile() || stat.size > 64 * 1024) throw new Error();
    const data = JSON.parse(await readFile(path, 'utf8'));
    if (!fields(data) || !record(data) || data.version !== 1 || data.expert_id !== id || !Number.isSafeInteger(data.revision) || (data.revision as number) < 1 || !Number.isFinite(Date.parse(data.created_at as string)) || !Number.isFinite(Date.parse(data.updated_at as string))) throw new Error();
    delete data.purpose;
    return data as unknown as ExpertAgent;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new ExpertError(404, 'Expert definition not found.');
    throw new ExpertError(500, 'The Expert definition could not be read. Its file is unchanged.');
  }
}
export async function listLegacyAgents(folder = legacyAgentsRoot()) {
  const files = await readdir(folder).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return []; throw e; });
  return Promise.all(files.filter(f => f.endsWith('.json') && uuid(f.slice(0, -5))).map(f => readLegacyAgent(f.slice(0, -5), folder)));
}
