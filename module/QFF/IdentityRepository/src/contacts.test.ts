/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createFixtureProfile, createContact, readContact, readContacts, updateContact, resolveContactFolder, readProfile, deleteProfile, updateIdentity, addPreference } from "./repository.ts";
import { BuddyService } from "./buddy.ts";
import { buddyArchiveFile, buddyFile, readBuddyMemory } from "./buddy-memory.ts";
import type { BuddyProposal } from "./contracts.ts";

async function setup(t: { after(fn: () => Promise<unknown>): void }) {
  const root = await mkdtemp(join(tmpdir(), "qff-contacts-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const id of ["OWNER", "OTHER"]) await createFixtureProfile({ external_id: id, identity: { name: id, summary: `${id} PRIVATE PROFILE` }, properties: { preferences: [] }, relations: { relations: [] } }, root);
  return { root, folder: join(root, "OWNER"), other: join(root, "OTHER"), buddy: new BuddyService() };
}
const approve = (p: BuddyProposal) => ({ proposal_id: p.proposal_id, revision: p.revision, category: p.category, preference: p.preference, confirmed: true });
const request = (message: string) => ({ request_id: randomUUID(), message });
const suggestion = (extra = {}) => ({ category: "like", keyword: "Photography", definition: "Enjoys photography.", evidence: "Alex likes photography", reason: "You explicitly described this interest.", affinity: 0.5, context: "Invented club", source_preference_id: null, target_contact_id: "OTHER", ...extra });

test("contacts persist independently, reject duplicates and stale edits, and participate in profile deletion revisions", async t => {
  const { folder, other } = await setup(t);
  const original = await readProfile(other, "OTHER");
  const before = await readProfile(folder, "OWNER");
  const created = await createContact(folder, "OWNER", { contact_id: "OTHER", identity: { name: "Alex", age: 28, location: "Brisbane", details: [{ label: "Pets", value: "Cat" }] } });
  assert.equal(created.owner_identity_id, "OWNER");
  assert.equal(JSON.parse(await readFile(join(folder, "contacts/OTHER/OTHER-identity.json"), "utf8")).name, "Alex");
  assert.notEqual((await readProfile(folder, "OWNER")).profile_revision, before.profile_revision);
  await assert.rejects(deleteProfile(folder, "OWNER", before.profile_revision), { status: 412 });
  await createContact(other, "OTHER", { contact_id: "OWNER", identity: { name: "Owner as known by Alex" } });
  assert.equal((await readContacts(other, "OTHER"))[0].contact_id, "OWNER");
  await assert.rejects(readContact(other, "OTHER", "OTHER"), { status: 404 });
  const lock = join(folder, "OWNER-identity.json.lock");
  await writeFile(lock, "");
  await assert.rejects(updateContact(folder, "OWNER", "OTHER", created.identity_revision, { location: "Busy" }), { status: 409 });
  await rm(lock);
  const updated = await updateContact(folder, "OWNER", "OTHER", created.identity_revision, { location: "Sydney" });
  assert.equal(updated.identity.age, 28); assert.equal(updated.identity.location, "Sydney");
  assert.deepEqual(updated.identity.details, created.identity.details);
  assert.deepEqual((await readProfile(other, "OTHER")).profile, original.profile);
  await assert.rejects(updateContact(folder, "OWNER", "OTHER", created.identity_revision, { name: "Stale" }), { status: 412 });
  await assert.rejects(createContact(folder, "OWNER", { contact_id: "OTHER", identity: { name: "Duplicate" } }), { status: 409 });
  await assert.rejects(updateContact(folder, "OWNER", "OTHER", updated.identity_revision, { details: [{ label: "Pets", value: "Cat" }, { label: " pets ", value: "Dog" }] }), { status: 400 });
  await assert.rejects(updateContact(folder, "OWNER", "OTHER", updated.identity_revision, { owner_identity_id: "OTHER" }), { status: 400 });
  assert.equal((await readContact(folder, "OWNER", "OTHER")).identity.name, "Alex");
});

test("contact resolution rejects traversal, symlink directories/files and mismatched ownership", async t => {
  const { folder, other } = await setup(t);
  await assert.rejects(createContact(folder, "OWNER", { contact_id: "../OTHER", identity: { name: "Escape" } }), { status: 400 });
  await symlink(other, join(folder, "contacts/OTHER"));
  await assert.rejects(readContact(folder, "OWNER", "OTHER"), { status: 404 });
  await rm(join(folder, "contacts/OTHER"));
  await createContact(folder, "OWNER", { contact_id: "OTHER", identity: { name: "Alex" } });
  const properties = join(folder, "contacts/OTHER/OTHER-properties.json");
  await rm(properties); await symlink(join(other, "OTHER-properties.json"), properties);
  await assert.rejects(readContact(folder, "OWNER", "OTHER"), { status: 400 });
  await rm(properties); await writeFile(properties, JSON.stringify({ identity_id: "OTHER", owner_identity_id: "OTHER", preferences: [] }));
  await assert.rejects(readContact(folder, "OWNER", "OTHER"), { status: 404 });
});

test("AI sees all owned contact details; approval updates only the contact and preserves human review", async t => {
  const { folder, other, buddy } = await setup(t);
  await createContact(folder, "OWNER", { contact_id: "OTHER", identity: { name: "Alex", summary: "OWNER KNOWS ALEX", location: "Brisbane" } });
  await createContact(folder, "OWNER", { contact_id: "UNRELATED", identity: { name: "Morgan", summary: "IRRELEVANT DETAIL" } });
  await createContact(other, "OTHER", { contact_id: "PRIVATE", identity: { name: "Hidden person", summary: "OTHER PRIVATE CONTACT" } });
  const before = await readProfile(other, "OTHER");
  const first = await buddy.chat(folder, "OWNER", request("Alex likes photography"), { async complete(_system, input: any) {
    assert.equal(input.contacts.length, 2); assert.equal(input.contacts[0].summary, "OWNER KNOWS ALEX");
    assert.equal(input.contacts[1].summary, "IRRELEVANT DETAIL");
    assert.equal(input.coverage.contacts, 2); assert.equal(input.coverage.truncated, false);
    assert.doesNotMatch(JSON.stringify(input), /OTHER PRIVATE PROFILE|OTHER PRIVATE CONTACT/);
    return { reply: "You can review this for Alex.", suggestions: [suggestion()] };
  } });
  assert.equal(first.error, undefined);
  const p = first.proposals[0];
  assert.equal(p.target_contact_id, "OTHER"); assert.equal(p.target_name, "Alex");
  assert.equal(p.preference!.personas[0].persona, "", "AI cannot invent a new Context");
  assert.equal((await readContact(folder, "OWNER", "OTHER")).preferences.length, 0);
  await assert.rejects(buddy.approve(other, "OTHER", approve(p)), { status: 404 });
  await assert.rejects(buddy.approve(folder, "OWNER", { ...approve(p), confirmed: false }), { status: 400 });
  const result = await buddy.approve(folder, "OWNER", approve(p));
  assert.deepEqual(await new BuddyService().approve(folder, "OWNER", approve(p)), result);
  assert.equal((await readContact(folder, "OWNER", "OTHER")).preferences.length, 1);
  assert.deepEqual((await readProfile(other, "OTHER")).profile, before.profile);
  assert.equal((await readProfile(folder, "OWNER")).profile.properties.preferences.length, 0);
  const duplicate = await buddy.chat(folder, "OWNER", request("Alex likes photography"), { async complete() { return { reply: "Already recorded.", suggestions: [suggestion()] }; } });
  assert.equal(duplicate.proposals.length, 0);
  const korean = await buddy.chat(folder, "OWNER", request("Alex는 사진을 좋아해"), { async complete(_system, input: any) {
    assert.equal(input.contacts[0].contact_id, "OTHER");
    return { reply: "이미 기록되어 있어요.", suggestions: [] };
  } });
  assert.equal(korean.error, undefined);
  const invalid = await buddy.chat(folder, "OWNER", request("Hidden person likes photography"), { async complete() { return { reply: "Invalid", suggestions: [suggestion({ target_contact_id: "PRIVATE", evidence: "Hidden person likes photography" })] }; } });
  assert.equal(invalid.error, undefined);
  assert.equal(invalid.reply, "Invalid");
  assert.match(invalid.notice!, /couldn't confirm whether/);
  assert.deepEqual(invalid.proposals, []);
});

test("archive restore survives reload, preserves history, remains reviewable and never approves on restore", async t => {
  const { folder, other, buddy } = await setup(t);
  await createContact(folder, "OWNER", { contact_id: "OTHER", identity: { name: "Alex" } });
  const { proposals: [p] } = await buddy.chat(folder, "OWNER", request("Alex likes photography"), { async complete() { return { reply: "Review for Alex.", suggestions: [suggestion()] }; } });
  const archived = await buddy.archive(folder, "OWNER", p.proposal_id);
  const repeat = await buddy.chat(folder, "OWNER", request("Alex likes photography"), { async complete() { return { reply: "That recommendation is in Archive.", suggestions: [suggestion()] }; } });
  assert.equal(repeat.proposals.length, 0, "Archived duplicates stay out of active review");
  const archiveFile = buddyArchiveFile(folder, "OWNER");
  await writeFile(`${archiveFile}.lock`, "");
  await assert.rejects(buddy.restore(folder, "OWNER", p.proposal_id), { status: 409 });
  assert.equal((await readBuddyMemory(folder, "OWNER")).memory.proposals[0].status, "archived");
  await rm(`${archiveFile}.lock`);
  await assert.rejects(buddy.restore(other, "OTHER", p.proposal_id), { status: 404 });
  const contact = await readContact(folder, "OWNER", "OTHER");
  await addPreference(await resolveContactFolder(folder, "OTHER"), "OTHER", contact.revision, { keyword: "Reading", definition: "Enjoys reading", kind: "interest", personas: [] });
  await buddy.restore(folder, "OWNER", p.proposal_id);
  const restored = (await new BuddyService().memory(folder, "OWNER")).memory.proposals[0];
  assert.equal(restored.status, "pending"); assert.equal(restored.archived_at, archived.archived_at);
  assert.deepEqual(restored.preference, p.preference); assert.deepEqual(restored.history?.map(h => h.action), ["archived", "restored"]);
  await buddy.restore(folder, "OWNER", p.proposal_id);
  assert.equal((await readContact(folder, "OWNER", "OTHER")).preferences.length, 1);
  await assert.rejects(buddy.approve(folder, "OWNER", approve(restored)), { status: 412 });
  const reviewed = await buddy.review(folder, "OWNER", p.proposal_id);
  await buddy.approve(folder, "OWNER", { ...approve(reviewed), preference: { ...reviewed.preference, definition: "Enjoys portrait photography." } });
  assert.equal((await readContact(folder, "OWNER", "OTHER")).preferences.length, 2);
  const savedArchive = JSON.parse(await readFile(archiveFile, "utf8")).proposals[0];
  assert.equal(savedArchive.status, "approved");
  assert.equal(savedArchive.preference!.definition, "Enjoys portrait photography.");
  assert.deepEqual(savedArchive.original_preference, p.preference, "Original recommendation survives edited approval after restore");
  assert.equal(JSON.parse(await readFile(buddyFile(folder, "OWNER"), "utf8")).proposals.length, 0, "Archive history has one authoritative record");
  await assert.rejects(buddy.restore(folder, "OWNER", p.proposal_id), { status: 409 });
});

test("large contact records are fully available without a name gate or arbitrary character limit", async t => {
  const { folder, buddy } = await setup(t);
  await createContact(folder, "OWNER", { contact_id: "OTHER", identity: { name: "Alex" } });
  await createContact(folder, "OWNER", { contact_id: "LARGE", identity: { name: "Morgan", details: Array.from({ length: 5 }, (_, i) => ({ label: `Note ${i}`, value: "x".repeat(4000) })) } });
  let called = 0;
  const provider = { async complete(_system: string, input: any) { called++; assert.equal(input.contacts.length, 2); assert.equal(input.contacts.find((c: any) => c.contact_id === "LARGE").details.length, 5); return { reply: "Hello", suggestions: [] }; } };
  await buddy.chat(folder, "OWNER", request("Tell me about Alex"), provider);
  assert.equal(called, 1);
  const result = await buddy.chat(folder, "OWNER", request("Tell me about Morgan"), provider);
  assert.equal(result.error, undefined); assert.equal(called, 2);
});

test("profile detail labels reject normalized duplicates without changing unrelated information", async t => {
  const { folder } = await setup(t);
  const before = await readProfile(folder, "OWNER");
  assert.throws(() => updateIdentity(folder, "OWNER", before.identity_revision, { details: [{ label: "Pets", value: "Cat" }, { label: "Ｐｅｔｓ", value: "Dog" }] }), { status: 400 });
  assert.deepEqual((await readProfile(folder, "OWNER")).profile, before.profile);
  await assert.rejects(createFixtureProfile({ external_id: "DUPLICATE", identity: { name: "Duplicate", details: [{ label: "Pets", value: "Cat" }, { label: "pets", value: "Dog" }] }, properties: { preferences: [] }, relations: { relations: [] } }, join(folder, "contacts")), { status: 400 });
});


test("default contact IDs use readable names, preserve Unicode and disambiguate occupied paths", async t => {
  const { folder } = await setup(t);
  for (const [name, expected] of [["Josh", "josh"], ["JOSH", "josh-2"], ["David Wu", "david-wu"], ["김민수", "김민수"], ["../Outside", "outside"], ["🎉", "contact"]]) {
    const saved = await createContact(folder, "OWNER", { identity: { name } });
    assert.equal(saved.contact_id, expected);
    const identity = JSON.parse(await readFile(join(folder, "contacts", expected, `${expected}-identity.json`), "utf8"));
    assert.equal(identity.identity_id, expected); assert.equal(identity.name, name);
    assert.equal((await readContact(folder, "OWNER", expected)).identity.name, name);
  }
  assert.equal((await readContacts(folder, "OWNER")).length, 6);
  const korean = await readContact(folder, "OWNER", "김민수");
  await updateContact(folder, "OWNER", "김민수", korean.identity_revision, { name: "김민수 친구" });
  assert.equal((await readContact(folder, "OWNER", "김민수")).identity.name, "김민수 친구", "Later name edits preserve stable references");
});
