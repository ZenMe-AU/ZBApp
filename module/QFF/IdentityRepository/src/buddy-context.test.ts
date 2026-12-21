/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BuddyService } from "./buddy.ts";
import { loadBuddyContext } from "./buddy-context.ts";
import { buddyFile, updateBuddyMemory } from "./buddy-memory.ts";
import { createFixtureProfile, createContact, updateContact, readContact, readProfile, updateIdentity, addPreference, migrateContactsDirectory, readContacts, commitContactUpdate } from "./repository.ts";
import { openAICompatibleBuddy } from "./buddy-provider.ts";
import type { ContactUpdateProposal } from "./contracts.ts";

async function setup(t: { after(fn: () => Promise<unknown>): void }) {
  const root = await mkdtemp(join(tmpdir(), "qff-context-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const id of ["DM", "ET"]) await createFixtureProfile({ external_id: id, identity: { name: `${id} owner`, summary: `${id} authoritative private information` }, properties: { preferences: [] }, relations: { relations: [] } }, root);
  const folder = join(root, "DM"), other = join(root, "ET");
  await createContact(folder, "DM", { contact_id: "ET", identity: { name: "Elliot", age: 28, location: "Brisbane", details: [{ label: "Pets", value: "One cat" }] } });
  return { root, folder, other, buddy: new BuddyService() };
}
const request = (message: string) => ({ request_id: randomUUID(), message });
const response = (updates: unknown[] = []) => ({ async complete() { return { reply: "Review this contact update.", suggestions: [], contact_updates: updates }; } });
const update = (extra = {}) => ({ target_contact_id: "ET", field: "location", value: "Sydney", evidence: "She moved to Sydney", reason: "You stated a new location.", ...extra });
const approve = (p: ContactUpdateProposal) => ({ proposal_id: p.proposal_id, revision: p.revision, confirmed: true });

test("later replies see a failed save notice alongside the earlier assistant reply", async t => {
  const { folder, buddy } = await setup(t);
  const first = await buddy.chat(folder, "DM", request("I enjoy golf."), { async complete() {
    return { reply: "Saved!", suggestions: [], profile_updates: [{ source: 999, kind: "like", label: "Golf" }] };
  } });
  assert(first.notice);
  await buddy.chat(folder, "DM", { ...request("Did you save that?"), conversation_id: first.conversation_id }, { async complete(_system, input: any) {
    const previous = input.messages.find((m: any) => m.role === "assistant" && m.content === "Saved!");
    assert.equal(previous.persistence_notice, first.notice);
    assert.equal(input.profile.preferences.length, 0);
    return { reply: "It is not in your saved preferences.", suggestions: [] };
  } });
});

test("each generation sees fresh identity, boundaries, contacts and all memory without name or count gates", async t => {
  const { folder, other, buddy } = await setup(t);
  const first = await buddy.chat(folder, "DM", request("Tell me about Elliot"), response());
  const profile = await readProfile(folder, "DM");
  await updateIdentity(folder, "DM", profile.identity_revision, { location: "Perth" });
  await addPreference(folder, "DM", profile.revision, { keyword: "Quiet spaces", definition: "Avoid noisy venues", kind: "boundary", personas: [] });
  const contact = await readContact(folder, "DM", "ET");
  await updateContact(folder, "DM", "ET", contact.identity_revision, { location: "Melbourne" });
  await createContact(folder, "DM", { identity: { name: "Someone never mentioned", summary: "Remember this too" } });
  await createContact(other, "ET", { contact_id: "SECRET", identity: { name: "PRIVATE CONTACT" } });
  await updateBuddyMemory(folder, "DM", memory => {
    for (let i = 0; i < 12; i++) memory.conversations.push({ conversation_id: randomUUID(), title: `Old ${i}`, mode: "diary", diary_date: "2024-01-01", diary_focus: "today", created_at: "2024-01-01T00:00:00Z", updated_at: "2024-01-01T00:00:00Z", turns: [{ request_id: randomUUID(), content: `Unique unrelated memory ${i}`, reply: `Old response ${i}`, created_at: "2024-01-01T00:00:00Z", status: "complete" }] });
  });
  const next = await buddy.chat(folder, "DM", { ...request("Where does she live?"), conversation_id: first.conversation_id }, { async complete(_system, input: any) {
    assert.equal(input.context_version, 2); assert.equal(input.profile.location, "Perth");
    assert.equal(input.profile.preferences[0].kind, "boundary");
    assert.equal(input.contacts.find((c: any) => c.contact_id === "ET").location, "Melbourne");
    assert.equal(input.contacts.length, 2); assert.equal(input.memories.length, 24);
    assert.equal(input.messages.length, 3); assert.equal(input.coverage.truncated, false);
    assert.equal(input.memories.filter((m: any) => m.content === "Unique unrelated memory 0").length, 1);
    assert.equal(input.profile.preference_history.length, 0);
    assert.doesNotMatch(JSON.stringify(input), /ET authoritative private information|PRIVATE CONTACT/);
    return { reply: "Your saved contact now says Melbourne.", suggestions: [] };
  } });
  assert.equal(next.error, undefined);
  await assert.rejects(loadBuddyContext(other, "DM", first.conversation_id, first.request_id), { status: 404 });
  await assert.rejects(readContacts(other, "DM"), { status: 404 });
});

test("a contact fact supports review, archive/restore, edited approval and idempotent recovery without touching the authoritative identity", async t => {
  const { folder, other, buddy } = await setup(t);
  const authoritative = await readFile(join(other, "ET-identity.json"), "utf8");
  const result = await buddy.chat(folder, "DM", request("She moved to Sydney"), response([update()]));
  const p = result.proposals[0]; assert.equal(result.error, undefined); assert(p.proposal_type === "contact_update");
  assert.equal((await readContact(folder, "DM", "ET")).identity.location, "Brisbane");
  await assert.rejects(buddy.approve(other, "ET", approve(p)), { status: 400 });
  await assert.rejects(buddy.approve(folder, "DM", { ...approve(p), confirmed: false }), { status: 400 });
  await buddy.archive(folder, "DM", p.proposal_id);
  await assert.rejects(buddy.approve(folder, "DM", approve(p)), { status: 409 });
  await buddy.restore(folder, "DM", p.proposal_id);
  const changed = await readContact(folder, "DM", "ET");
  await updateContact(folder, "DM", "ET", changed.identity_revision, { occupation: "Designer" });
  await assert.rejects(buddy.approve(folder, "DM", approve(p)), { status: 412 });
  const latest = await buddy.review(folder, "DM", p.proposal_id); assert(latest.proposal_type === "contact_update");
  const approved = await buddy.approve(folder, "DM", { ...approve(latest), contact_value: "North Sydney", target_contact_id: "DM", field: "name" });
  assert.deepEqual(await new BuddyService().approve(folder, "DM", approve(latest)), approved);
  const saved = await readContact(folder, "DM", "ET");
  assert.equal(saved.identity.location, "North Sydney"); assert.equal(saved.identity.name, "Elliot");
  assert.equal(saved.identity.occupation, "Designer"); assert.equal(saved.identity.age, 28);
  assert.deepEqual(saved.identity.details, [{ label: "Pets", value: "One cat" }]);
  assert.equal(saved.preferences.length, 0);
  assert.equal(await readFile(join(other, "ET-identity.json"), "utf8"), authoritative);
  const persisted = (await buddy.memory(folder, "DM")).memory.proposals[0];
  assert.equal(persisted.status, "approved"); assert.equal(persisted.original_contact_update?.value, "Sydney");
});

test("contact updates discard unknown targets, fabricated evidence and invalid fields without hiding the reply", async t => {
  const { folder, buddy } = await setup(t);
  for (const raw of [update({ target_contact_id: "FOREIGN" }), update({ field: "owner_identity_id" }), update({ field: "age", value: -8 }), update({ evidence: "Not said" }), update({ field: "name", value: null })]) {
    const result = await buddy.chat(folder, "DM", request("She moved to Sydney"), response([raw]));
    assert.equal(result.error, undefined);
    assert.equal(result.reply, "Review this contact update.");
    assert.match(result.notice!, /couldn't confirm whether/);
    assert.equal(result.proposals.length, 0);
  }
  const first = await buddy.chat(folder, "DM", request("She moved to Sydney"), response([update(), update()]));
  assert.equal(first.proposals.length, 1);
  const duplicate = await buddy.chat(folder, "DM", request("She moved to Sydney"), response([update()]));
  assert.equal(duplicate.proposals.length, 0);
  await buddy.archive(folder, "DM", first.proposals[0].proposal_id);
  assert.equal((await buddy.chat(folder, "DM", request("She moved to Sydney"), response([update()]))).proposals.length, 0);
});

test("contact receipt reconciles a crashed memory update in both context loading and archive access", async t => {
  const { folder, buddy } = await setup(t);
  const r = await buddy.chat(folder, "DM", request("She moved to Sydney"), response([update()]));
  const p = r.proposals[0]; assert(p.proposal_type === "contact_update");
  await commitContactUpdate(folder, "DM", "ET", p.revision, p.proposal_id, "location", "Sydney");
  assert.equal((await buddy.memory(folder, "DM")).memory.proposals[0].status, "approved");
  const context = await loadBuddyContext(folder, "DM", r.conversation_id, r.request_id);
  assert.equal(context.payload.decisions[0].status, "approved");
  await assert.rejects(buddy.archive(folder, "DM", p.proposal_id), { status: 409 });
  await assert.rejects(buddy.restore(folder, "DM", p.proposal_id), { status: 409 });
});

test("legacy Contacts directories migrate to contacts without data loss", async t => {
  const { folder } = await setup(t);
  const before = await readContact(folder, "DM", "ET");
  await rename(join(folder, "contacts"), join(folder, "Contacts"));
  assert.deepEqual(await readContact(folder, "DM", "ET"), before);
  await migrateContactsDirectory(folder, "DM");
  assert.deepEqual(await readContact(folder, "DM", "ET"), before);
  assert.equal(JSON.parse(await readFile(join(folder, "contacts/ET/ET-identity.json"), "utf8")).location, "Brisbane");
});

test("model context overflow is explicit and sanitized; saved messages and full context remain available", async t => {
  const { folder, buddy } = await setup(t);
  const provider = openAICompatibleBuddy({ QFF_AI_MODE: "live", LLM_BASE_URL: "http://127.0.0.1:12345/v1", LLM_MODEL: "test" }, async () => new Response(JSON.stringify({ error: { code: "context_length_exceeded", message: "private details" } }), { status: 400 }));
  const result = await buddy.chat(folder, "DM", request("Remember everything"), provider);
  assert.match(result.error!, /model's capacity/); assert.doesNotMatch(result.error!, /private details/);
  const memory = JSON.parse(await readFile(buddyFile(folder, "DM"), "utf8"));
  assert.equal(memory.conversations[0].turns[0].content, "Remember everything");
  assert.equal(memory.conversations[0].turns[0].usage[0].context.truncated, false);
});

const newContactProvider = (identity: unknown = { name: "Josh", location: "Brisbane", summary: "My friend" }, extra = {}) => ({
  async complete() { return { reply: "Save Josh as a new contact? Review the recommendation first.", suggestions: [], contact_creates: [{ identity, evidence: "Josh is my friend and lives in Brisbane.", reason: "You introduced a new person.", ...extra }] }; },
});
const introduceJosh = () => request("Josh is my friend and lives in Brisbane.");

test("new contacts require approval, survive archive/reload, and enter only the owner's latest context", async t => {
  const { folder, other, buddy } = await setup(t);
  const otherBefore = await readFile(join(other, "ET-identity.json"), "utf8");
  const result = await buddy.chat(folder, "DM", introduceJosh(), newContactProvider());
  assert.equal(result.error, undefined);
  const p = result.proposals[0]; assert(p.proposal_type === "contact_create");
  assert.equal((await readContacts(folder, "DM")).length, 1, "No contact before approval");
  await assert.rejects(buddy.approve(folder, "DM", { proposal_id: p.proposal_id, revision: p.revision }), { status: 400 });
  await assert.rejects(buddy.approve(other, "ET", { proposal_id: p.proposal_id, revision: p.revision, confirmed: true }), { status: 400 });
  await buddy.archive(folder, "DM", p.proposal_id);
  const reloaded = new BuddyService();
  const archived = (await reloaded.memory(folder, "DM")).memory.proposals[0];
  assert.equal(archived.status, "archived"); assert.deepEqual(archived.contact_create, p.contact_create);
  await assert.rejects(reloaded.approve(folder, "DM", { proposal_id: p.proposal_id, revision: p.revision, confirmed: true }), { status: 409 });
  await reloaded.restore(folder, "DM", p.proposal_id);
  await reloaded.review(folder, "DM", p.proposal_id);
  await assert.rejects(reloaded.approve(folder, "DM", { proposal_id: p.proposal_id, revision: "wrong", confirmed: true }), { status: 412 });
  const input = { proposal_id: p.proposal_id, revision: p.revision, confirmed: true, target_contact_id: "ET", contact_create: { ...p.contact_create, location: "Brisbane CBD" } };
  const saved = await reloaded.approve(folder, "DM", input);
  assert("contact_id" in saved);
  assert.equal(saved.contact_id, p.target_contact_id, "Client cannot redirect the generated ID");
  const contact = await readContact(folder, "DM", p.target_contact_id);
  assert.equal(contact.identity.location, "Brisbane CBD"); assert.equal(contact.identity.summary, "My friend");
  const beforeRetry = await readFile(join(folder, "contacts", p.target_contact_id, `${p.target_contact_id}-identity.json`), "utf8");
  await new BuddyService().approve(folder, "DM", input);
  assert.equal((await readContacts(folder, "DM")).length, 2);
  assert.equal(await readFile(join(folder, "contacts", p.target_contact_id, `${p.target_contact_id}-identity.json`), "utf8"), beforeRetry);
  await assert.rejects(reloaded.archive(folder, "DM", p.proposal_id), { status: 409 });
  const context = await loadBuddyContext(folder, "DM", result.conversation_id, result.request_id);
  assert.equal(context.payload.contacts.find(c => c.contact_id === p.target_contact_id)?.location, "Brisbane CBD");
  assert.equal(context.memory.proposals[0].status, "approved");
  assert.doesNotMatch(JSON.stringify(context.payload), /buddy_contact_creation/);
  assert.equal(await readFile(join(other, "ET-identity.json"), "utf8"), otherBefore);
  assert.deepEqual(await readContacts(other, "ET"), []);
});

test("new contact receipts recover after interrupted memory persistence without duplicate writes", async t => {
  const { folder, buddy } = await setup(t);
  const result = await buddy.chat(folder, "DM", introduceJosh(), newContactProvider());
  const p = result.proposals[0]; assert(p.proposal_type === "contact_create");
  const original = await readFile(buddyFile(folder, "DM"), "utf8");
  await buddy.approve(folder, "DM", { proposal_id: p.proposal_id, revision: p.revision, confirmed: true, contact_create: { name: "Joshua", location: "Sydney" } });
  await writeFile(buddyFile(folder, "DM"), original);
  const recovered = (await new BuddyService().memory(folder, "DM")).memory.proposals[0];
  assert.equal(recovered.status, "approved"); assert.equal(recovered.contact_create?.name, "Joshua");
  assert.deepEqual(recovered.original_contact_create, p.contact_create);
  await assert.rejects(buddy.archive(folder, "DM", p.proposal_id), { status: 409 });
  await buddy.approve(folder, "DM", { proposal_id: p.proposal_id, confirmed: true });
  assert.equal((await readContacts(folder, "DM")).length, 2);
  assert.equal((await buddy.memory(folder, "DM")).memory.proposals[0].contact_create?.location, "Sydney");
});

test("new contact duplicates are suppressed and concurrent/manual additions cannot be overwritten", async t => {
  const { folder, buddy } = await setup(t);
  const first = await buddy.chat(folder, "DM", introduceJosh(), newContactProvider());
  const p = first.proposals[0]; assert(p.proposal_type === "contact_create");
  assert.equal((await buddy.chat(folder, "DM", introduceJosh(), newContactProvider())).proposals.length, 0);
  await buddy.archive(folder, "DM", p.proposal_id);
  assert.equal((await buddy.chat(folder, "DM", introduceJosh(), newContactProvider())).proposals.length, 0);
  await buddy.restore(folder, "DM", p.proposal_id);
  const manual = await createContact(folder, "DM", { identity: { name: " JOSH ", location: "Perth" } });
  await assert.rejects(buddy.approve(folder, "DM", { proposal_id: p.proposal_id, revision: p.revision, confirmed: true }), { status: 409 });
  assert.equal((await readContact(folder, "DM", manual.contact_id)).identity.location, "Perth");
  assert.equal((await buddy.memory(folder, "DM")).memory.proposals[0].status, "pending");
  assert.equal((await buddy.chat(folder, "DM", introduceJosh(), newContactProvider())).proposals.length, 0);
  await buddy.approve(folder, "DM", { proposal_id: p.proposal_id, revision: p.revision, confirmed: true, contact_create: { name: "Josh from work", location: "Brisbane" } });
  assert.equal((await readContacts(folder, "DM")).length, 3);
});

test("new contact output discards invalid generated data while approval still validates input", async t => {
  const { folder, buddy } = await setup(t);
  for (const [identity, extra] of [
    [{ name: "Josh", owner_identity_id: "ET" }, {}], [{ name: "Josh", identity_id: "../ET" }, {}],
    [{ name: "Josh", age: 151 }, {}], [{ name: "" }, {}], [{ name: "Josh", location: null }, {}],
    [{ name: "Someone else" }, {}], [{ name: "Josh" }, { evidence: "Fabricated quote" }],
    [{ name: "Josh" }, { target_contact_id: "ET" }],
  ] as [unknown, Record<string, unknown>][]) {
    const result = await buddy.chat(folder, "DM", introduceJosh(), newContactProvider(identity, extra));
    assert.equal(result.error, undefined);
    assert.equal(result.reply, "Save Josh as a new contact? Review the recommendation first.");
    assert.match(result.notice!, /couldn't confirm whether/);
    assert.equal(result.proposals.length, 0);
  }
  const result = await buddy.chat(folder, "DM", introduceJosh(), newContactProvider());
  const p = result.proposals[0]; assert(p.proposal_type === "contact_create");
  for (const identity of [{ name: "" }, { name: "Josh", owner_identity_id: "ET" }, { name: "Josh", age: -1 }]) {
    await assert.rejects(buddy.approve(folder, "DM", { proposal_id: p.proposal_id, revision: p.revision, confirmed: true, contact_create: identity }), { status: 400 });
  }
  assert.equal((await readContacts(folder, "DM")).length, 1);
  assert.equal((await buddy.memory(folder, "DM")).memory.proposals[0].status, "pending");
});
