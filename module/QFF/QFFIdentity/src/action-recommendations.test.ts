import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionRecommendations, recommendationCount } from './action-recommendations.ts';
import type { BuddyMemory, BuddyTurn } from '../../IdentityRepository/src/contracts.ts';
test('advice survives reload independently of profile approval and respects conversation feedback', () => {
  const turn = { request_id: 'a', content: 'Should I play?', reply: 'Try a short session.', recommendation: true, status: 'complete', created_at: '2026-12-20' } as BuddyTurn;
  const memory: BuddyMemory = { version: 1, identity_id: 'TEST', proposals: [], conversations: [{ conversation_id: 'c', title: 'Advice', mode: 'chat', created_at: '', updated_at: '', turns: [turn] }] };
  assert.equal(recommendationCount(JSON.parse(JSON.stringify(memory))), 1);
  memory.conversations[0].turns.push({ ...turn, request_id: 'b', recommendation: false, feedback: { kind: 'not_now', target_request_id: 'a' } });
  assert.equal(actionRecommendations(memory).length, 0);
  assert.equal(memory.proposals.length, 0);
});
