// Explicit live Azure check with synthetic HTTP Repository data; no user files or history writes.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startFixture } from '../tests/http-fixture.ts';
import { loadTwin, answerTwin, parseQuery } from '../../func/src/twin.ts';
import { twinProvider } from '../../func/src/provider.ts';
const host = await startFixture();
try {
  const values = JSON.parse(await readFile(new URL('../../func/local.settings.json', import.meta.url), 'utf8')).Values;
  const env = { ...process.env, ...values, IDT_MCP_ENABLED: '1', QFF_IDENTITY_API_URL: host.url };
  assert.match(new URL(env.IDT_LLM_BASE_URL).hostname, /\.(openai|services\.ai)\.azure\.com$/);
  const context = await loadTwin('DT', false, env);
  const answer = await answerTwin(context, parseQuery({ message: 'Do I like mini golf and screen golf? What do you know about hiking?' }), twinProvider(env), env);
  console.log(JSON.stringify({ status: answer.status, reply: answer.reply, evidence: answer.evidence.map(e => e.source_id), retrieval: context.retrieval }));
  assert.equal(answer.status, 'grounded');
  for (const id of ['preference:mini', 'preference:screen', 'preference:want']) assert(answer.evidence.some(e => e.source_id === id), `Missing evidence: ${id}`);
} finally { await host.close(); }
