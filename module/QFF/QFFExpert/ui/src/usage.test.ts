import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addUsage } from './usage.ts';
test('reload and repeated result rendering cannot double count an AI run', () => {
  const result = { request_id: 'r', complete: true, total_identities: 0, findings: [], metrics: { total_tokens: 15, cost_min_usd: 0.01, cost_max_usd: 0.02 } };
  const first = addUsage([], result);
  assert.deepEqual(addUsage(JSON.parse(JSON.stringify(first)), result), first);
  assert.equal(addUsage(first, { ...result, request_id: 'next', metrics: undefined })[1].metrics.total_tokens, undefined);
});
