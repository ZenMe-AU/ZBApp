/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { buddyFeedbackLabels } from "./contracts.ts";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { BuddyMemory, BuddyMemorySnapshot, BuddyUsage, SavedBuddyProposal } from "./contracts.ts";
import { etag, replaceJson, RequestError, validateIdentity, validateContactCreation, contactIdPattern } from "./repository.ts";

export const buddyMemoryLimit = 5 * 1024 * 1024;
const emptyMemory = (id: string): BuddyMemory => ({ version: 1, identity_id: id, conversations: [], proposals: [] });
const initialText = (id: string) => JSON.stringify(emptyMemory(id));
export const buddyFile = (folder: string, id: string) => join(folder, `${id}-buddy.json`);
export const buddyArchiveFile = (folder: string, id: string) => join(folder, `${id}-buddy-archive.json`);
const isArchived = (p: SavedBuddyProposal) => p.status === "archived" || p.status === "dismissed";
// Once archived, keep the authoritative record here even after restoration.
// This preserves history and makes each transition a single atomic file write.
const hasArchiveHistory = (p: SavedBuddyProposal) => isArchived(p) || p.archived_at !== undefined;
const emptyArchive = (id: string) => ({ version: 1, identity_id: id, proposals: [] as SavedBuddyProposal[] });

function validUsage(usage: BuddyUsage) {
  const count = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
  return usage && typeof usage.created_at === "string" && usage.context
    && [usage.context.characters, usage.context.messages, usage.context.memories, usage.context.preferences, usage.context.decisions].every(count)
    && (usage.context.character_limit === undefined || (count(usage.context.character_limit) && usage.context.character_limit > 0))
    && [usage.context.contacts, usage.context.available_contacts].every(v => v === undefined || count(v))
    && (usage.tokens === undefined || [usage.tokens.cost_min_usd, usage.tokens.cost_max_usd].every(v => v === undefined || (typeof v === "number" && Number.isFinite(v) && v >= 0)))
    && (usage.tokens === undefined || (usage.tokens && typeof usage.tokens.model === "string"
      && [usage.tokens.input_tokens, usage.tokens.output_tokens, usage.tokens.total_tokens, usage.tokens.cached_input_tokens, usage.tokens.reasoning_tokens, usage.tokens.context_window_tokens, usage.tokens.ai_calls, usage.tokens.metered_calls, usage.tokens.priced_calls].every(v => v === undefined || count(v))));
}

function validContactUpdate(p: SavedBuddyProposal) {
  if (p.proposal_type === "identity_update") {
    try { validateIdentity({ [p.identity_update.field]: p.identity_update.value }); }
    catch { return false; }
    return p.category === "identity" && !p.target_contact_id && typeof p.revision === "string";
  }
  if (p.proposal_type === "contact_create") {
    try { validateContactCreation(p.contact_create); } catch { return false; }
    return !!p.target_contact_id && p.category === "contact" && typeof p.revision === "string";
  }
  if (p.proposal_type !== "contact_update") return !!p.preference;
  const update = p.contact_update;
  const scalar = (v: unknown) => v === null || typeof v === "string" || (typeof v === "number" && Number.isFinite(v));
  return !!update && !!p.target_contact_id && p.category === "contact"
    && ["name", "age", "gender", "location", "occupation", "summary"].includes(update.field)
    && scalar(update.previous) && scalar(update.value);
}

function parseMemory(text: string, id: string): BuddyMemory {
  let value: BuddyMemory;
  try { value = JSON.parse(text); } catch { throw new RequestError(500, "Buddy memory could not be read. The saved file has been left unchanged."); }
  if (!value || value.version !== 1 || value.identity_id !== id || !Array.isArray(value.conversations) || !Array.isArray(value.proposals)
    || value.conversations.some(c => !c || typeof c.conversation_id !== "string" || !["chat", "diary"].includes(c.mode) || !Array.isArray(c.turns)
      || (c.purpose !== undefined && (c.purpose !== "missing_info" || c.mode !== "chat"))
      || (c.missing_question_id !== undefined && (c.purpose !== "missing_info" || typeof c.missing_question_id !== "string" || !/^[a-f0-9]{24}$/.test(c.missing_question_id)))
      || c.turns.some((t, index) => !t || typeof t.request_id !== "string" || typeof t.content !== "string" || !["processing", "complete", "failed"].includes(t.status)
        || (t.recommendation !== undefined && typeof t.recommendation !== "boolean")
        || (t.notice !== undefined && (typeof t.notice !== "string" || !t.notice.trim() || t.notice.length > 1000))
        || (t.feedback !== undefined && (!t.feedback || !Object.hasOwn(buddyFeedbackLabels, t.feedback.kind)
          || typeof t.feedback.target_request_id !== "string"
          || !c.turns.slice(0, index).some(source => source.request_id === t.feedback!.target_request_id && source.status === "complete" && !!source.reply)))
        || (t.usage !== undefined && (!Array.isArray(t.usage) || t.usage.some(u => !validUsage(u))))))
    || value.proposals.some(p => !p || typeof p.proposal_id !== "string" || !["pending", "resolved", "approved", "archived", "dismissed"].includes(p.status) || !validContactUpdate(p)
      || (p.archived_at !== undefined && typeof p.archived_at !== "string")
      || (p.target_contact_id !== undefined && (typeof p.target_contact_id !== "string" || !contactIdPattern.test(p.target_contact_id)))
      || (p.history !== undefined && (!Array.isArray(p.history) || p.history.some(h => !h || !["archived", "restored"].includes(h.action) || typeof h.at !== "string"))))) {
    throw new RequestError(500, "Buddy memory has an unsupported format. The saved file has been left unchanged.");
  }
  return value;
}

async function readText(file: string, initial: string) {
  let text: string;
  try {
    if ((await stat(file)).size > buddyMemoryLimit) throw new RequestError(413, "The Buddy memory file exceeds its supported size.");
    text = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    text = initial;
  }
  return text;
}

function parseArchive(text: string, id: string) {
  let value;
  try { value = JSON.parse(text); } catch { throw new RequestError(500, "Buddy archive could not be read. The saved file has been left unchanged."); }
  const archive = parseMemory(JSON.stringify({ ...value, conversations: [] }), id);
  if (archive.proposals.some(p => !hasArchiveHistory(p))) throw new RequestError(500, "Buddy archive has an unsupported format. The saved file has been left unchanged.");
  return { version: archive.version, identity_id: id, proposals: archive.proposals };
}

function snapshot(original: string, archived: string, id: string): BuddyMemorySnapshot {
  const memory = parseMemory(original, id);
  const archive = parseArchive(archived, id);
  // The archive wins if a process stopped after saving it but before cleaning up memory.
  const proposals = new Map(memory.proposals.map(p => [p.proposal_id, p]));
  for (const p of archive.proposals) proposals.set(p.proposal_id, p);
  memory.proposals = [...proposals.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return { revision: etag(JSON.stringify([original, archived])), memory };
}

export async function readBuddyMemory(folder: string, id: string): Promise<BuddyMemorySnapshot> {
  // Read memory first: archive writes always precede removal from memory.
  const original = await readText(buddyFile(folder, id), initialText(id));
  const archived = await readText(buddyArchiveFile(folder, id), JSON.stringify(emptyArchive(id)));
  const result = snapshot(original, archived, id);
  if (parseMemory(original, id).proposals.some(isArchived)) {
    await updateBuddyMemory(folder, id, () => {});
    return readBuddyMemory(folder, id);
  }
  return result;
}

export async function updateBuddyMemory<T>(folder: string, id: string, update: (memory: BuddyMemory, revision: string) => T | Promise<T>) {
  let result!: T;
  await replaceJson(buddyFile(folder, id), async original => {
    const archiveFile = buddyArchiveFile(folder, id);
    const archived = await readText(archiveFile, JSON.stringify(emptyArchive(id)));
    const { memory, revision } = snapshot(original, archived, id);
    result = await update(memory, revision);
    const archive = { version: 1, identity_id: id, proposals: memory.proposals.filter(hasArchiveHistory) };
    const active = { ...memory, proposals: memory.proposals.filter(p => !hasArchiveHistory(p)) };
    for (const value of [archive, active]) {
      if (Buffer.byteLength(JSON.stringify(value, null, 2) + "\n") > buddyMemoryLimit) throw new RequestError(413, "Buddy memory is full.");
    }
    if (JSON.stringify(archive) !== JSON.stringify(parseArchive(archived, id))) {
      await replaceJson(archiveFile, () => archive, { initial: JSON.stringify(emptyArchive(id)), private: true, maxBytes: buddyMemoryLimit });
    }
    return active;
  }, { initial: initialText(id), private: true, maxBytes: buddyMemoryLimit });
  return result;
}
