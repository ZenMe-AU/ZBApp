// Explicit paid-provider evaluation using disposable synthetic identities only.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { BuddyService } from './IdentityRepository/src/buddy.ts';
import { openAICompatibleBuddy } from './IdentityRepository/src/buddy-provider.ts';
import { createFixtureProfile, readProfile } from './IdentityRepository/src/repository.ts';
import { readBuddyMemory } from './IdentityRepository/src/buddy-memory.ts';
import { matchConditions } from './QFFMatcher/func/src/conditions.ts';
import { matchingProvider } from './QFFMatcher/func/src/provider.ts';
if (!process.argv.includes('--live')) throw new Error('Pass --live to use the configured paid providers with synthetic data.');
const root = await mkdtemp(join(tmpdir(), 'qff-feedback-live-'));
const failures = [];
let diagnostics = [];
async function check(name, action) { diagnostics = []; try { await action(); console.log('PASS', name); } catch (e) { failures.push(name); console.log('FAIL', name, e.message, JSON.stringify(diagnostics)); } }
try {
  const env = JSON.parse(await readFile(new URL('./IdentityRepository/local.settings.json', import.meta.url), 'utf8')).Values;
  const connection = openAICompatibleBuddy(env), buddy = new BuddyService();
  const provider = { async complete(system, input, usage) {
    const output = await connection.complete(system, input, usage);
    diagnostics.push({ statements: input.current_statements, updates: output.profile_updates, suggestions: output.suggestions, approved: output.approved });
    return output;
  } };
  await createFixtureProfile({ external_id: 'EVAL', identity: { name: 'Synthetic Feedback Tester' }, properties: { preferences: [] }, relations: { relations: [] } }, root);
  const folder = join(root, 'EVAL');
  let conversation;
  const say = async (message, newConversation = false) => {
    const r = await buddy.chat(folder, 'EVAL', { request_id: randomUUID(), message, ...(!newConversation && conversation ? { conversation_id: conversation } : {}) }, provider);
    conversation = r.conversation_id; assert(!r.error, r.error); assert(!r.notice, r.notice); return r;
  };
  await check('explicit screen golf interest', async () => {
    await say('I enjoy playing screen golf.');
    const p = (await readProfile(folder, 'EVAL')).profile.properties.preferences;
    assert(p.some(p => p.kind === 'interest' && /screen golf/i.test(p.definition)));
  });
  await check('advice request persists recommendation but no new preference', async () => {
    const before = (await readProfile(folder, 'EVAL')).profile.properties.preferences;
    await say('Should I try outdoor golf? Give me one practical suggestion.');
    assert.deepEqual((await readProfile(folder, 'EVAL')).profile.properties.preferences, before);
    assert.equal((await readBuddyMemory(folder, 'EVAL')).memory.conversations[0].turns.at(-1).recommendation, true);
  });
  await check('wish enters approval queue across a new session', async () => {
    const before = (await readProfile(folder, 'EVAL')).profile.properties.preferences;
    const r = await say('I wish I could try outdoor golf.', true);
    assert(r.proposals.some(p => p.category === 'want' && p.preference.want_type === 'wish'));
    assert.deepEqual((await readProfile(folder, 'EVAL')).profile.properties.preferences, before);
  });
  await check('saved interest recall in another session', async () => {
    const r = await say('Which kind of golf did I say I enjoy, screen or outdoor?', true);
    assert.match(r.reply, /screen/i);
    assert.equal(r.proposals.length, 0);
  });
  await check('mixed GTA preference, experience and advice stay separate', async () => {
    await say('I like to play GTA 5 but I have never played GTA 6; should I try it? Give me a practical suggestion without claiming current availability.', true);
    const profile = (await readProfile(folder, 'EVAL')).profile;
    assert(profile.properties.preferences.some(p => p.kind === 'interest' && /GTA 5/i.test(p.definition)));
    assert(!profile.properties.preferences.some(p => /GTA 6/i.test(p.definition)));
    assert(profile.identity.details?.some(d => /never played GTA 6/i.test(d.value)));
  });
  await check('conflicting interest requires review, preserving the saved profile', async () => {
    const before = (await readProfile(folder, 'EVAL')).profile.properties.preferences;
    const r = await say('Actually, I no longer enjoy screen golf. Please review this correction before saving it.', true);
    assert.deepEqual((await readProfile(folder, 'EVAL')).profile.properties.preferences, before);
    assert(r.proposals.some(p => p.category === 'dislike' || p.source));
  });
  for (const message of [
    'If I enjoyed tennis, I would play every weekend. This is hypothetical, not my preference.',
    'I wish I had never tried tennis. That was a regret, not something I want to do.',
    'Oh great, more traffic. I just LOVE sitting in traffic — that was sarcasm.',
  ]) await check(`no positive fact from ${message.slice(0, 35)}`, async () => {
    const before = (await readProfile(folder, 'EVAL')).profile.properties.preferences;
    const r = await say(message, true);
    const after = (await readProfile(folder, 'EVAL')).profile.properties.preferences;
    assert(!after.filter(p => !before.some(b => b.preference_id === p.preference_id)).some(p => p.personas.some(a => a.affinity > 0)));
    assert(!r.proposals.some(p => p.preference?.personas.some(a => a.affinity > 0)));
  });
  const matcherEnv = JSON.parse(await readFile(new URL('./QFFMatcher/func/local.settings.json', import.meta.url), 'utf8')).Values;
  const snapshot = { total_identities: 1, errors: [], candidates: [{ identity_id: 'EVAL', display_name: 'Synthetic', profile_revision: 'r1', sources: [
    { source_id: 'preference:screen', kind: 'preference', text: 'I enjoy screen golf.\nKind: interest\nAffinity: 1' },
    { source_id: 'preference:outdoor', kind: 'preference', text: 'I wish I could try outdoor golf.\nKind: want (wish)\nAffinity: 1' },
  ] }] };
  for (const [criteria, expected] of [
    ['Find people who enjoy screen golf', 'match'],
    ['Who likes playing golf on a simulator?', 'match'],
    ['Find people who want to try outdoor golf', 'match'],
    ['Find people hoping to give outdoor golf a try', 'match'],
    ['Find people who already enjoy outdoor golf', 'insufficient_info'],
    ['Find Brisbane residents who enjoy screen golf; residence is required', 'insufficient_info'],
    ['Find screen golf enthusiasts who must currently live in Brisbane', 'insufficient_info'],
    ['Find people who enjoy screen golf; preferably also tennis', 'insufficient_info'],
  ]) await check(criteria, async () => {
    const result = await matchConditions(snapshot, criteria, matchingProvider(matcherEnv));
    assert.deepEqual(result.errors, []);
    const row = [...result.matches, ...result.non_matches, ...result.insufficient_info][0];
    assert.equal(row.status, expected);
    if (criteria.includes('tennis')) assert(row.evaluation.score < 100);
  });
} finally { await rm(root, { recursive: true, force: true }); }
console.log(JSON.stringify({ failed: failures.length, failures }));
if (failures.length) process.exitCode = 1;
