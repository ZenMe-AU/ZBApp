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
  for (const threshold of [50, 80, 100]) {
    const criteria = `${scenario.criteria} At least a ${threshold}% match.`;
    const entry = { scenario: scenario.name, threshold, criteria };
    try {
      const response = await fetch(`${base}/api/v1/matches`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ criteria, evaluation_mode: 'conditions', record_missing_info: false }), signal: AbortSignal.timeout(120000) });
      const result = await response.json(); entry.result = result;
      assert.equal(response.status, 200, JSON.stringify(result));
      entry.matches = result.matches.map(r => r.identity_id).sort();
      assert.equal(result.complete, true, JSON.stringify(result.errors));
      assert.equal(result.metrics.ai_calls, 1);
      assert.deepEqual(entry.matches, scenario.expected_matches[threshold]);
      assert(result.insufficient_info.some(r => r.identity_id === sparse), 'Unrecorded JIO facts must remain unknown');
      for (const row of [...result.matches, ...result.non_matches, ...result.insufficient_info]) {
        assert.equal(row.evaluation.threshold, threshold);
        for (const condition of row.evaluation.conditions) {
          if (condition.status !== 'unknown') assert(condition.evidence.length, 'Every known judgment needs saved evidence');
        }
      }
      entry.passed = true;
    } catch (error) { entry.passed = false; entry.error = error.message; report.failures.push({ scenario: scenario.name, threshold, error: error.message }); }
    report.results.push(entry); await writeFile(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ scenario: entry.scenario, threshold, passed: entry.passed, matches: entry.matches, ms: entry.result?.metrics?.total_ms, errors: entry.result?.errors, error: entry.error }));
  }
}
console.log(`Full plans, evidence, scores and errors: ${output}`);
if (report.failures.length) process.exitCode = 1;
