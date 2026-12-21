import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUsage, estimateCost, summarizeCalls } from './ai-usage.mjs';
test('provider formats, cached tokens, tariff ranges and missing prices stay explicit', () => {
  const tokens = normalizeUsage({ input_tokens: 1000000, output_tokens: 1000000, prompt_cache_hit_tokens: 500000 });
  assert.equal(tokens.total_tokens, 2000000);
  const cost = estimateCost(tokens, 'https://api.deepseek.com', 'deepseek-flash');
  assert.equal(cost.cost_min_usd, 0.6765); assert.equal(cost.cost_max_usd, 1.353);
  assert.deepEqual(estimateCost(tokens, 'https://custom.example', 'deepseek-flash'), {});
  assert.deepEqual(estimateCost({}, 'https://api.deepseek.com', 'deepseek-flash'), {});
  const custom = JSON.stringify([{ hostname: 'custom.example', model: 'deployment', input: 2, output: 8, cached: 1 }]);
  assert.equal(estimateCost(tokens, 'https://custom.example', 'deployment', custom).cost_min_usd, 9.5);
  assert.deepEqual(estimateCost(tokens, 'https://custom.example', 'deployment', '{}'), {});
});
test('call aggregation counts partial failures without inventing zero usage or double counting callbacks', () => {
  const summary = summarizeCalls([{ model: 'x', input_tokens: 10, output_tokens: 5, total_tokens: 15 }, { model: 'x' }]);
  assert.equal(summary.ai_calls, 2); assert.equal(summary.metered_calls, 1);
  assert.equal(summary.total_tokens, 15); assert.equal(summary.cost_min_usd, undefined);
  assert.equal(normalizeUsage({ prompt_tokens: -1 }).input_tokens, undefined);
});
