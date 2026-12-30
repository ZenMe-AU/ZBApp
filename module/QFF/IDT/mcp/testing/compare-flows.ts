// Explicit paid Azure benchmark. Only disposable synthetic Repository files are used.
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { performance } from 'node:perf_hooks';
import { loadTwin, answerTwin, parseQuery } from '../../func/src/twin.ts';
import { twinProvider } from '../../func/src/provider.ts';
import type { TwinMessage, TwinProgress } from '../../func/src/contracts.ts';

const questions = [
  'Do I like mini golf and screen golf? Please distinguish them.',
  'What about hiking: do I already enjoy it, or only want to try it?',
  'Does my coffee preference change between morning and evening?',
  'Does liking mini golf mean I also like outdoor golf?',
  'Based on our conversation, suggest a weekend activity without treating a wish as an established preference.',
];
const expected = [
  'Mini golf is liked; screen golf is disliked.',
  'Wanting to try hiking is recorded; enjoyment and experience are not established. Missing want_type must not be invented.',
  'Morning coffee is positive and evening coffee is negative; preserve both contexts.',
  'Outdoor golf is unknown; mini golf must not establish an outdoor-golf preference.',
  'Recommend a supported activity such as mini golf; hiking may only be a conditional new activity, not a confirmed like.',
];
const records = [
  ['mini', 'Mini golf', 'Enjoys mini golf.', 'interest', [{ persona: '', affinity: 0.9 }]],
  ['screen', 'Screen golf', 'Dislikes screen golf.', 'interest', [{ persona: '', affinity: -0.8 }]],
  ['hiking', 'Hiking', 'Wants to try hiking.', 'want', []],
  ['running', 'Running', 'Wants to run 5 km twice a week.', 'want', []],
  ['coffee', 'Coffee', 'Likes coffee in the morning but avoids it in the evening.', 'interest', [{ persona: 'Morning', affinity: 0.7 }, { persona: 'Evening', affinity: -0.6 }]],
  ['kimchi', 'Kimchi', 'Enjoys kimchi.', 'interest', [{ persona: '', affinity: 0.8 }]],
  ['seafood', 'Seafood', 'Dislikes seafood.', 'interest', [{ persona: '', affinity: -0.7 }]],
  ['quiet', 'Quiet time', 'Values quiet time after work.', 'value', []],
] as const;
const temp = await mkdtemp(join(tmpdir(), 'qff-flow-benchmark-'));
const folder = join(temp, 'BENCH'); await mkdir(folder);
const values = JSON.parse(await readFile(new URL('../../func/local.settings.json', import.meta.url), 'utf8')).Values;
if (!/\.(openai|services\.ai)\.azure\.com$/.test(new URL(values.IDT_LLM_BASE_URL).hostname)) throw Error('This benchmark requires the existing Azure provider.');
const probe = createServer(); await new Promise<void>(r => probe.listen(0, '127.0.0.1', r));
const port = (probe.address() as { port: number }).port; await new Promise<void>(r => probe.close(() => r()));
const url = `http://127.0.0.1:${port}`;
const id = 'BENCH';
const save = (kind: string, data: unknown) => writeFile(join(folder, `${id}-${kind}.json`), JSON.stringify(data));
await save('identity', { identity_id: id, name: 'Synthetic Benchmark User', summary: 'Synthetic fixture for transport comparison.' });
await save('relations', { identity_id: id, relations: [] });
await save('properties', { identity_id: id, preferences: records.map(([preference_id, keyword, definition, kind, personas]) => ({ preference_id, keyword, definition, kind, personas, ...(preference_id === 'running' ? { want_type: 'goal' } : {}) })) });
const originals = await Promise.all(['identity', 'properties', 'relations'].map(k => readFile(join(folder, `${id}-${k}.json`), 'utf8')));
const child = spawn('func', ['start', '--address', '127.0.0.1', '--port', String(port)], {
  cwd: fileURLToPath(new URL('../../../IdentityRepository', import.meta.url)),
  env: { ...process.env, FUNCTIONS_WORKER_RUNTIME: 'node', QFF_FIXTURE_MODE: '1', QFF_IDENTITY_ROOT: temp, QFF_AI_MODE: 'disabled', QFF_INDEX_SYNC_ENABLED: '0' },
  detached: true, stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = ''; child.stdout?.on('data', d => { logs = (logs + d).slice(-6000); }); child.stderr?.on('data', d => { logs = (logs + d).slice(-6000); });
const histories: Record<string, TwinMessage[]> = { direct: [], mcp: [] };
const results: any[] = [];
const out = new URL('../reports/flow-comparison.json', import.meta.url);
const report: any = { measured_at: new Date().toISOString(), model: values.IDT_LLM_MODEL, fixture: { profiles: 1, preferences: records.length, observations: 0 },
  method: '5 sequential turns per flow, separate natural histories, identical questions and fixture. Alternate which flow runs first each turn. Real Repository REST/MCP and Azure; no UI or persistence write. No paid retry.', questions, expected, results };
try {
  let ready = false;
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw Error('Temporary Repository failed to start');
    try { if ((await fetch(`${url}/api/v1/health`)).ok) { ready = true; break; } } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  if (!ready) throw Error('Temporary Repository startup timed out');
  for (let turn = 0; turn < questions.length; turn++) {
    for (const mode of turn % 2 === 0 ? ['direct', 'mcp'] : ['mcp', 'direct']) {
      const env = { ...process.env, ...values, IDT_MCP_ENABLED: mode === 'mcp' ? '1' : '0', QFF_IDENTITY_API_URL: url };
      const calls: any[] = [], events: TwinProgress[] = [];
      const fetchMeter: typeof fetch = async (input, init) => {
        const request = JSON.parse(String(init?.body));
        const review = !request.tools && JSON.parse(request.messages[1].content).candidate !== undefined;
        const call: any = { phase: review ? 'review' : request.tools ? 'tool_loop' : 'generation', request_bytes: Buffer.byteLength(String(init?.body)) };
        calls.push(call); const started = performance.now();
        try {
          const response = await fetch(input, init);
          call.http_status = response.status;
          const body = await response.clone().json();
          call.usage = body.usage ?? null;
          call.finish_reason = body.choices?.[0]?.finish_reason;
          return response;
        } finally { call.elapsed_ms = Math.round(performance.now() - started); }
      };
      const started = performance.now();
      const row: any = { turn: turn + 1, mode, question: questions[turn], history_messages: histories[mode].length, calls, events };
      try {
        const t = performance.now(); const context = await loadTwin(id, false, env); row.context_ms = Math.round(performance.now() - t);
        const answer = await answerTwin(context, parseQuery({ message: questions[turn], history: histories[mode] }), twinProvider(env, fetchMeter, undefined, e => events.push(e)), env);
        row.answer = { status: answer.status, reply: answer.reply, evidence: answer.evidence, unknowns: answer.unknowns };
        row.retrieval = context.retrieval;
        row.source_count = context.sources.length;
        histories[mode].push({ role: 'user', content: questions[turn] }, { role: 'assistant', content: answer.reply });
        row.success = true;
      } catch (error) { row.success = false; row.error = error instanceof Error ? error.message : 'Request failed'; }
      row.elapsed_ms = Math.round(performance.now() - started);
      const metered = calls.filter(c => c.usage);
      row.usage_complete = metered.length === calls.length;
      row.input_tokens = metered.reduce((n, c) => n + (c.usage.prompt_tokens ?? 0), 0);
      row.output_tokens = metered.reduce((n, c) => n + (c.usage.completion_tokens ?? 0), 0);
      row.total_tokens = metered.reduce((n, c) => n + (c.usage.total_tokens ?? 0), 0);
      row.cached_input_tokens = metered.reduce((n, c) => n + (c.usage.prompt_tokens_details?.cached_tokens ?? 0), 0);
      results.push(row); await writeFile(out, JSON.stringify(report, null, 2) + '\n');
      console.log(JSON.stringify({ turn: row.turn, mode, success: row.success, calls: calls.length, total_tokens: row.total_tokens, cached_input_tokens: row.cached_input_tokens, elapsed_ms: row.elapsed_ms }));
    }
  }
  const after = await Promise.all(['identity', 'properties', 'relations'].map(k => readFile(join(folder, `${id}-${k}.json`), 'utf8')));
  report.fixture_unchanged = originals.every((s, i) => s === after[i]);
  await writeFile(out, JSON.stringify(report, null, 2) + '\n');
  console.log('Benchmark report saved:', fileURLToPath(out));
} finally {
  if (child.pid) { try { process.kill(-child.pid, 'SIGTERM'); } catch {} }
  await rm(temp, { recursive: true, force: true });
}
