// Opt-in real-service/model test. Reads current fixture profiles; writes no identity/Missing Info data.
// Start Identity Repository, QFF Repository and Matcher and refresh the embedding index first.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
const scenarios = JSON.parse(await readFile(new URL('./testing/fixture-scenarios.json', import.meta.url), 'utf8'));
const base = process.env.MATCHER_TEST_URL || 'http://127.0.0.1:7192';
const report = { tested_at: new Date().toISOString(), results: [], failures: [] };
const output = process.env.MATCHER_TEST_REPORT || '/tmp/qff-fixture-matching-results.json';
const sparse = '1ec642f0-01f1-4b91-96b0-6b34dec87847';
const selected = scenarios.filter(s => !process.env.MATCHER_TEST_SCENARIO || s.name === process.env.MATCHER_TEST_SCENARIO);
assert(selected.length, 'Unknown fixture scenario');
for (const scenario of selected) {
  let previousPlan, previousEvaluations;
  for (const threshold of scenario.thresholds || [50, 80, 100]) {
    const criteria = scenario.criteria;
    const entry = { scenario: scenario.name, threshold, criteria };
    try {
      const response = await fetch(`${base}/api/v1/matches`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ criteria, match_threshold: threshold, evaluation_mode: 'conditions', record_missing_info: false }), signal: AbortSignal.timeout(120000) });
      const result = await response.json(); entry.result = result;
      assert.equal(response.status, 200, JSON.stringify(result));
      entry.matches = result.matches.map(r => r.identity_id).sort();
      if (previousPlan) {
        assert.equal(result.metrics.plan_cache_hit, 1);
        assert.deepEqual(result.plan, previousPlan, 'Changing only the threshold must retain the interpretation');
      }
      previousPlan = result.plan;
      assert.equal(result.complete, true, JSON.stringify(result.errors));
      assert.equal(result.metrics.assessment_cache_hit, previousEvaluations ? 1 : 0);
      assert.equal(result.metrics.ai_calls, previousEvaluations ? 0 : 1);
      assert.equal(result.metrics.embedding_calls, previousEvaluations ? 0 : 1);
      assert.deepEqual(entry.matches, scenario.expected_matches[threshold]);
      assert(result.insufficient_info.some(r => r.identity_id === sparse), 'Unrecorded JIO facts must remain unknown');
      const rows = [...result.matches, ...result.non_matches, ...result.insufficient_info];
      for (const [id, score] of Object.entries(scenario.expected_scores || {})) {
        assert.equal(rows.find(row => row.identity_id === id)?.evaluation.score, score, `${id}: score must follow its recorded preferences`);
      }
      for (const category of ['non_matches', 'insufficient_info']) {
        for (const id of scenario[`expected_${category}`] || []) {
          assert(result[category].some(row => row.identity_id === id), `${id}: an explicit denial must stay distinct from missing information`);
        }
      }
      if (scenario.ignored_attribute) assert(result.plan.ignored_attributes?.some(q => q.includes(scenario.ignored_attribute)), 'Explain the excluded attribute');
      if (scenario.no_preference_conditions) assert.equal(result.plan.conditions.length, 0, 'Attributes must not become preference criteria');
      for (const row of [...result.matches, ...result.non_matches, ...result.insufficient_info]) {
        assert.equal(row.evaluation.threshold, threshold);
        for (const condition of row.evaluation.conditions) {
          if (condition.status !== 'unknown') assert(condition.evidence.length, 'Every known judgment needs saved evidence');
        }
      }
      const evaluations = [...result.matches, ...result.non_matches, ...result.insufficient_info].map(row => ({ id: row.identity_id, score: row.evaluation.score, required: row.evaluation.required_status, conditions: row.evaluation.conditions.map(c => ({ id: c.id, status: c.status })) })).sort((a, b) => a.id.localeCompare(b.id));
      if (previousEvaluations) assert.deepEqual(evaluations, previousEvaluations, 'The same fixture facts must retain their condition judgments and scores');
      previousEvaluations = evaluations;
      entry.passed = true;
    } catch (error) { entry.passed = false; entry.error = error.message; report.failures.push({ scenario: scenario.name, threshold, error: error.message }); }
    report.results.push(entry); await writeFile(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ scenario: entry.scenario, threshold, passed: entry.passed, matches: entry.matches, ms: entry.result?.metrics?.total_ms, errors: entry.result?.errors, error: entry.error }));
  }
}
console.log(`Full plans, evidence, scores and errors: ${output}`);
if (report.failures.length) process.exitCode = 1;
