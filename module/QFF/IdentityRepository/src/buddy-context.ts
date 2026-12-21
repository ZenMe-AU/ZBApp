/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import type { BuddyConversation, BuddyMemory, BuddyMessage, ContactSnapshot, Identity, Preference, ProfileSnapshot } from "./contracts.ts";
import { verifyIdentityOwner, readContacts, readProfile, RequestError } from "./repository.ts";
import { readBuddyMemory } from "./buddy-memory.ts";

import { organizerInput } from "./profile-organizer.ts";
import { buddyMissingInfoContext } from "./missing-info.ts";

function personalInformation(identity: Identity) {
  const { identity_id, name, age, gender, location, occupation, summary, details, personas } = identity;
  return { identity_id, name, age, gender, location, occupation, summary, details, personas };
}
function preferenceInformation(p: Preference) {
  const { preference_id, keyword, definition, kind, want_type, personas, supersedes, superseded_by } = p;
  return { preference_id, keyword, definition, kind, want_type, personas, supersedes, superseded_by };
}
function conversationMessages(c: BuddyConversation) {
  return c.turns.flatMap(t => {
    const source = { conversation_id: c.conversation_id, request_id: t.request_id, mode: c.mode,
      date: c.diary_date || t.created_at.slice(0, 10), created_at: t.created_at, ...(t.feedback ? { feedback: t.feedback } : {}) };
    return [{ ...source, role: "user" as const, content: t.content },
      ...(t.reply ? [{ ...source, role: "assistant" as const, content: t.reply,
        ...(t.notice ? { persistence_notice: t.notice } : {}) }] : [])];
  });
}

// Receipts win after an interrupted write between the target file and Buddy memory.
export function reconcileBuddyApprovals(memory: BuddyMemory, snapshot: ProfileSnapshot, contacts: ContactSnapshot[]) {
  for (const p of memory.proposals) {
    if (p.proposal_type === "identity_update") {
      const receipt = snapshot.profile.identity.buddy_identity_updates?.[p.proposal_id];
      if (receipt) { p.original_identity_update ??= structuredClone(p.identity_update); p.identity_update.value = receipt.value; p.status = "approved"; p.approved_at = receipt.approved_at; }
      continue;
    }
    const target = contacts.find(c => c.contact_id === p.target_contact_id);
    if (p.proposal_type === "contact_create") {
      const created = contacts.find(c => c.identity.buddy_contact_creation?.proposal_id === p.proposal_id);
      const receipt = created?.identity.buddy_contact_creation;
      if (receipt?.proposal_id === p.proposal_id) {
        p.original_contact_create ??= structuredClone(p.contact_create);
        p.contact_create = structuredClone(receipt.identity); p.target_name = receipt.identity.name; p.target_contact_id = created!.contact_id;
        p.status = "approved"; p.approved_at = receipt.approved_at;
      }
      continue;
    }
    if (p.proposal_type === "contact_update") {
      const receipt = target?.identity.buddy_contact_updates?.[p.proposal_id];
      if (receipt) {
        p.original_contact_update ??= structuredClone(p.contact_update);
        p.contact_update.value = receipt.value; p.status = "approved"; p.approved_at = receipt.approved_at;
      }
      continue;
    }
    const saved = (p.target_contact_id ? target?.preferences ?? [] : snapshot.profile.properties.preferences).find(item => item.buddy_approval?.proposal_id === p.proposal_id);
    if (saved) {
      if (p.status !== "approved") {
        p.original_preference ??= structuredClone(p.preference); p.original_category ??= p.category;
        const { keyword, definition, kind, personas, want_type } = saved;
        p.preference = { keyword, definition, kind, personas, ...(want_type ? { want_type } : {}) };
      }
      p.status = "approved"; p.preference_id = saved.preference_id;
    }
  }
}

/** Build afresh for each generation. No keyword gate, recency slice or character truncation. */
export async function loadBuddyContext(folder: string, id: string, conversationId: string, requestId: string) {
  await verifyIdentityOwner(folder, id);
  const [snapshot, memorySnapshot, contacts] = await Promise.all([
    readProfile(folder, id) as unknown as Promise<ProfileSnapshot>, readBuddyMemory(folder, id), readContacts(folder, id),
  ]);
  const memory = memorySnapshot.memory;
  reconcileBuddyApprovals(memory, snapshot, contacts);
  const conversation = memory.conversations.find(c => c.conversation_id === conversationId);
  const turnIndex = conversation?.turns.findIndex(t => t.request_id === requestId) ?? -1;
  if (!conversation || turnIndex < 0) throw new RequestError(410, "This conversation or message is no longer available.");
  const turn = conversation.turns[turnIndex];
  const feedback = turn.feedback;
  const target = feedback && conversation.turns.find(t => t.request_id === feedback.target_request_id);
  let original = target;
  while (original?.feedback) original = conversation.turns.find(t => t.request_id === original!.feedback!.target_request_id);
  const rewrite_request = feedback && target && original ? { kind: feedback.kind, target_request_id: target.request_id,
    original_question: original.content, previous_reply: target.reply } : undefined;
  const conversation_feedback = conversation.turns.slice(0, turnIndex + 1).filter(t => t.feedback)
    .map(t => ({ ...t.feedback!, created_at: t.created_at }));
  const messages = conversationMessages({ ...conversation, turns: conversation.turns.slice(0, turnIndex + 1) });
  const memories = memory.conversations.filter(c => c.conversation_id !== conversationId).flatMap(conversationMessages);
  const preferences = snapshot.profile.properties.preferences.filter(p => !p.superseded_by);
  const decisions = memory.proposals.map(p => ({ proposal_id: p.proposal_id, status: p.status,
    priority: p.priority, target_contact_id: p.target_contact_id, created_at: p.created_at, archived_at: p.archived_at,
    preference_id: p.preference_id, ...(p.status === "approved" || p.status === "resolved" ? {} : { category: p.category, recommendation: p.preference, identity_update: p.proposal_type === "identity_update" ? p.identity_update : undefined, contact_update: p.contact_update, contact_create: p.contact_create }) }));
  const missing = conversation.mode === "chat" && !rewrite_request
    ? await buddyMissingInfoContext(folder, id, conversation.missing_question_id)
    : { groups: [] };
  const payload = {
    missing_info: { groups: missing.groups.map((group, index) => ({ ...group, answer_ref: index + 1 })), may_ask: conversation.purpose === "missing_info" && !rewrite_request && conversation.mode === "chat" },
    context_version: 2, owner_identity_id: id, loaded_at: new Date().toISOString(),
    sources: { identity_revision: snapshot.identity_revision, preferences_revision: snapshot.revision, memory_revision: memorySnapshot.revision,
      contacts: contacts.map(c => ({ contact_id: c.contact_id, identity_revision: c.identity_revision, preferences_revision: c.revision })) },
    profile: { ...personalInformation(snapshot.profile.identity), preferences: preferences.map(preferenceInformation),
      preference_history: snapshot.profile.properties.preferences.filter(p => p.superseded_by).map(preferenceInformation) },
    contacts: contacts.map(c => ({ contact_id: c.contact_id, ...personalInformation(c.identity),
      preferences: c.preferences.filter(p => !p.superseded_by).map(preferenceInformation),
      preference_history: c.preferences.filter(p => p.superseded_by).map(preferenceInformation) })),
    mode: conversation.mode, diary_date: conversation.diary_date, diary_focus: conversation.diary_focus,
    messages, memories, decisions, conversation_feedback, ...(rewrite_request ? { rewrite_request } : {}),
    current_statements: organizerInput({ label: "", value: turn.content }).sentences,
    coverage: { policy: "all_saved_authorized_context", truncated: false,
      conversations: memory.conversations.length, messages: messages.length, memories: memories.length,
      preferences: preferences.length, contacts: contacts.length, decisions: decisions.length },
  };
  const evidenceMessages: BuddyMessage[] = [...messages, ...memories].filter(m => !m.feedback);
  return { payload, snapshot, memory, contacts, preferences, evidenceMessages };
}
