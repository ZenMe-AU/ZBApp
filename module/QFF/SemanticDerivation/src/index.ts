import { readFile } from 'node:fs/promises';
import { client } from './http.ts';
import { embeddingProvider } from './provider.ts';
import { refreshPending } from './worker.ts';
try {
  const settings = JSON.parse(await readFile(new URL('../local.settings.json', import.meta.url), 'utf8')).Values;
  for (const [key, value] of Object.entries(settings)) if (process.env[key] === undefined && typeof value === 'string') process.env[key] = value;
} catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Invalid Semantic Derivation local settings.'); }
if (process.env.QFF_FIXTURE_MODE !== '1' || process.env.WEBSITE_SITE_NAME) throw new Error('Local fixture mode is required.');
const repo = client(process.env.QFF_REPOSITORY_API_URL || 'http://127.0.0.1:7182');
const identities = client(process.env.QFF_IDENTITY_API_URL || 'http://127.0.0.1:7181');
const provider = await embeddingProvider();
let running = false;
async function tick() {
  if (running) return;
  running = true;
  try { console.log('Embedding refresh:', await refreshPending(repo, identities, provider)); }
  catch { console.error('Embedding refresh could not run. Check service availability; pending work is retained.'); process.exitCode = process.argv.includes('--once') ? 1 : undefined; }
  finally { running = false; }
}
if (process.argv.includes('--once')) await tick();
else { console.log('Semantic Derivation: polling pending changes every 60 seconds.'); setInterval(() => void tick(), 60000); await tick(); }
