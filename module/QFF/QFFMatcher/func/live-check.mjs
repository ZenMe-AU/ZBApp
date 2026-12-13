// Opt-in live-provider regression check. Synthetic preferences only; no repository writes.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { matchConditions, scorePolicy } from './src/conditions.ts';
import { matchCandidates } from './src/matching.ts';
import { matchingProvider } from './src/provider.ts';
let local = {};
try { local = JSON.parse(await readFile(new URL('./local.settings.json', import.meta.url), 'utf8')).Values; }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const provider = matchingProvider({ ...local, ...process.env }), plans = new Map(), report = [];
const ids = rows => rows.map(r => r.identity_id).sort();
const snapshot = facts => ({ candidates: Object.entries(facts).map(([identity_id, facts]) => ({ identity_id, display_name: identity_id, profile_revision: 'synthetic', sources: Object.entries(facts).map(([kind, text]) => ({ source_id: `${kind}:test`, kind, text })) })), errors: [], total_identities: Object.keys(facts).length });
async function check(name, criteria, facts, expected, threshold = 80, research = false) {
  let calls = 0; const start = performance.now();
  const counted = { complete(system, input) { calls++; return provider.complete(system, input); } };
  const result = research ? await matchCandidates(snapshot(facts), { criteria }, counted) : await matchConditions(snapshot(facts), criteria, counted, scorePolicy(criteria, {}, threshold), plans);
  const entry = { name, threshold, calls, ms: Math.round(performance.now() - start), matches: ids(result.matches), excluded: ids(result.non_matches), unknown: ids(result.insufficient_info), scores: Object.fromEntries([...result.matches, ...result.non_matches, ...result.insufficient_info].map(r => [r.identity_id, r.evaluation?.score])), result };
  report.push(entry); await writeFile('/tmp/qff-preference-live-results.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...entry, result: undefined }));
  assert.equal(calls, 1); assert.equal(result.complete, true, JSON.stringify(result.errors));
  for (const key of ['matches', 'excluded', 'unknown']) assert.deepEqual(entry[key], expected[key], `${name}: ${key}; ${JSON.stringify(result.plan)}`);
  return result;
}
const friends = {
  EMMA: { identity: 'I am a university student living in Brisbane.' },
  OPEN: { identity: 'I am not a student. I live in Perth.', preference: 'I want to make new friends.' },
  CLOSED: { identity: 'I am a university student living in Brisbane.', preference: 'I do not want to make any new friends.' },
};
const friendship = 'I am a university student in Brisbane looking for friends.';
const expected = { matches: ['OPEN'], excluded: ['CLOSED'], unknown: ['EMMA'] };
const first = await check('Friendship needs willingness, not shared attributes', friendship, friends, expected);
assert.equal(first.insufficient_info[0].evaluation.score, 0);
await check('Research uses the same preference rule', friendship, friends, expected, 80, true);
const golfers = {
  GOLFER: { preference: 'I enjoy playing golf.' },
  OTHER: { preference: 'I enjoy playing cricket.' },
  DISLIKES: { preference: 'I dislike playing golf.' },
};
for (const criteria of ['Find university students who enjoy playing golf. Student status is required.', 'Find people who enjoy playing golf and have one million dollars in their bank account. Both are required.']) {
  for (const research of [false, true]) {
    const result = await check(`${research ? 'Research' : 'Expert'}: mandatory attributes must not withhold a preference match`, criteria, golfers, { matches: ['GOLFER'], excluded: ['DISLIKES'], unknown: ['OTHER'] }, 80, research);
    assert.deepEqual(result.matches[0].unknowns, []);
    assert(result.insufficient_info[0].unknowns.every(q => /golf/i.test(q)));
  }
}
for (const criteria of ['Who lives in Brisbane?', 'Find university students.']) {
  const result = await check('Attribute-only search: ' + criteria, criteria, friends, { matches: [], excluded: [], unknown: ['CLOSED', 'EMMA', 'OPEN'] });
  assert.equal(result.plan.conditions.length, 0);
}
await check('Enjoying study is different from student status', 'Find people who like studying.', {
  STUDENT: { identity: 'I am a university student.' },
  ENJOYS: { identity: 'I am retired, not a student.', preference: 'I love studying and learning.' },
  DISLIKES: { preference: 'I dislike studying.' },
}, { matches: ['ENJOYS'], excluded: ['DISLIKES'], unknown: ['STUDENT'] });
await check('Wanting money does not match owning money, even if mislabeled', 'Find people who like having a million dollars.', {
  RICH: { identity: 'I have one million dollars in my bank account.' },
  MISLABELED: { preference: 'My bank balance is one million dollars.' },
  WANTS: { preference: 'I would love to have a million dollars.' },
}, { matches: ['WANTS'], excluded: [], unknown: ['MISLABELED', 'RICH'] });
await check('Location preference is different from residence', 'Find people who want to live in Brisbane.', {
  RESIDENT: { identity: 'I live in Brisbane.' },
  WANTS: { identity: 'I live in Sydney.', preference: 'I want to live in Brisbane.' },
  REJECTS: { preference: 'I do not want to live in Brisbane.' },
}, { matches: ['WANTS'], excluded: ['REJECTS'], unknown: ['RESIDENT'] });
const sports = {
  ALL: { preference: 'I enjoy golf. I enjoy hiking. I enjoy swimming. I enjoy tennis. I enjoy surfing.' },
  FOUR: { preference: 'I enjoy golf. I enjoy hiking. I enjoy swimming. I enjoy tennis. I dislike surfing.' },
  THREE: { preference: 'I enjoy golf. I enjoy hiking. I enjoy swimming. I dislike tennis. I dislike surfing.' },
  UNKNOWN: { identity: 'I am a sports coach.' },
};
const criteria = 'Must enjoy golf. Optional preferences: enjoys hiking; enjoys swimming; enjoys tennis; enjoys surfing.';
for (const [threshold, matches, excluded] of [[50, ['ALL', 'FOUR', 'THREE'], []], [80, ['ALL', 'FOUR'], ['THREE']], [100, ['ALL'], ['FOUR', 'THREE']]]) {
  const result = await check('Preference thresholds', criteria, sports, { matches, excluded, unknown: ['UNKNOWN'] }, threshold);
  const scores = Object.fromEntries([...result.matches, ...result.non_matches].map(r => [r.identity_id, r.evaluation.score]));
  assert.deepEqual(scores, { ALL: 100, FOUR: 80, THREE: 60 });
}
sports.ALL.preference = 'I dislike golf. I enjoy hiking. I enjoy swimming. I enjoy tennis. I enjoy surfing.';
const fresh = await check('Cached plan still uses changed preferences', criteria, sports, { matches: ['FOUR'], excluded: ['ALL', 'THREE'], unknown: ['UNKNOWN'] });
assert.equal(fresh.metrics.plan_cache_hit, 1);
console.log('PASS: real AI; preference-only Expert/Research, Emma 0%, attribute-only guidance, semantic intent, mislabeled attributes, 50/80/100 thresholds, fresh evidence and one AI call per search. Report: /tmp/qff-preference-live-results.json');
