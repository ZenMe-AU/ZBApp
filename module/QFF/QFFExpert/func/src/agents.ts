import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExpertError, record, text } from './contracts.ts';
export interface ExpertAgent { version: 1; expert_id: string; name: string; expert_type?: string; purpose?: string; definition: string; revision: number; created_at: string; updated_at: string }
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
const root = () => process.env.QFF_EXPERT_AGENTS_ROOT || fileURLToPath(new URL('../.data/agents/', import.meta.url));
function fields(v: unknown): v is Record<string, unknown> & Pick<ExpertAgent, 'name' | 'definition'> {
  return record(v) && text(v.name, 120) && text(v.definition) && (v.expert_type === undefined || text(v.expert_type, 120)) && (v.purpose === undefined || typeof v.purpose === 'string' && v.purpose.length <= 1000);
}
export async function openAgent(id: string, folder = root()): Promise<ExpertAgent> {
  if (!uuid(id)) throw new ExpertError(400, 'Invalid Expert ID.');
  try {
    const path = join(folder, `${id}.json`), stat = await lstat(path);
    if (!stat.isFile() || stat.size > 64 * 1024) throw new Error();
    const data = JSON.parse(await readFile(path, 'utf8'));
    if (!fields(data) || !record(data) || data.version !== 1 || data.expert_id !== id || !Number.isSafeInteger(data.revision) || (data.revision as number) < 1 || !Number.isFinite(Date.parse(data.created_at as string)) || !Number.isFinite(Date.parse(data.updated_at as string))) throw new Error();
    return data as unknown as ExpertAgent;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new ExpertError(404, 'Expert definition not found.');
    throw new ExpertError(500, 'The Expert definition could not be read. Its file is unchanged.');
  }
}
export async function listAgents(folder = root()) {
  const files = await readdir(folder).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return []; throw e; });
  return Promise.all(files.filter(f => f.endsWith('.json') && uuid(f.slice(0, -5))).map(f => openAgent(f.slice(0, -5), folder)));
}
let writer: Promise<unknown> = Promise.resolve();
export function saveAgent(input: unknown, folder = root()): Promise<ExpertAgent> {
  if (!record(input) || !fields(input) || !uuid(input.expert_id) || !Number.isSafeInteger(input.expected_revision) || (input.expected_revision as number) < 0) return Promise.reject(new ExpertError(400, 'Provide an agent name, purpose (up to 1000 characters) and matching criteria (up to 6000 characters).'));
  const request = { expert_id: input.expert_id, name: input.name.trim(), ...(typeof input.expert_type === 'string' ? { expert_type: input.expert_type.trim() } : {}), ...(typeof input.purpose === 'string' ? { purpose: input.purpose.trim() } : {}), definition: input.definition.trim(), expected_revision: input.expected_revision as number };
  const task = writer.catch(() => {}).then(async () => {
    const old = await openAgent(request.expert_id, folder).catch(e => { if (e instanceof ExpertError && e.status === 404) return undefined; throw e; });
    const purpose = request.purpose ?? old?.purpose;
    const expert_type = request.expert_type ?? old?.expert_type;
    if ((purpose ? `Agent purpose: ${purpose}\n\nMatching criteria: ${request.definition}` : request.definition).length > 6000) throw new ExpertError(400, 'Keep the purpose and matching criteria within 6000 characters combined.');
    if (old && old.name === request.name && old.expert_type === expert_type && old.purpose === purpose && old.definition === request.definition) return old;
    if ((old?.revision ?? 0) !== request.expected_revision) throw new ExpertError(409, 'This Expert changed in another session. Reload it before saving.');
    const now = new Date().toISOString();
    const next: ExpertAgent = { version: 1, expert_id: request.expert_id, name: request.name, ...(expert_type === undefined ? {} : { expert_type }), ...(purpose === undefined ? {} : { purpose }), definition: request.definition, revision: (old?.revision ?? 0) + 1, created_at: old?.created_at ?? now, updated_at: now };
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const temporary = join(folder, `.${request.expert_id}.${randomUUID()}.tmp`);
    try { await writeFile(temporary, JSON.stringify(next, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); await rename(temporary, join(folder, `${request.expert_id}.json`)); }
    finally { await rm(temporary, { force: true }); }
    return next;
  });
  writer = task; return task;
}
