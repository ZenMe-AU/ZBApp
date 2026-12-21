import type { BuddyMemory } from '../../IdentityRepository/src/contracts.ts';

// Advice is persisted with its conversation, never converted into a profile fact.
export function actionRecommendations(memory: BuddyMemory) {
  return memory.conversations.flatMap(conversation => {
    const retired = new Set(conversation.turns.filter(t => t.status === 'complete'
      && t.feedback && ['not_now', 'another_suggestion'].includes(t.feedback.kind)).map(t => t.feedback!.target_request_id));
    return conversation.turns.filter(t => t.status === 'complete' && t.recommendation === true && t.reply && !retired.has(t.request_id))
      .map(turn => ({ conversation_id: conversation.conversation_id, mode: conversation.mode, turn }));
  }).sort((a, b) => b.turn.created_at.localeCompare(a.turn.created_at));
}
export function recommendationCount(memory: BuddyMemory) {
  return memory.proposals.filter(p => p.status === 'pending').length + actionRecommendations(memory).length;
}
