import { randomUUID } from "node:crypto";
import { readBuddyMemory, updateBuddyMemory } from "./buddy-memory.ts";
import { BuddyService } from "./buddy.ts";
import { applyChatQuestions, missingInfoRows, readMissingInfo } from "./missing-info.ts";

import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { organizeProfile, planOrganization } from "./profile-organizer.ts";
import type { Identity } from "./contracts.ts";
import { readProfile } from "./repository.ts";

test("review separates facts and purchase intent, checks evidence, keeps originals and prevents replay", async t => {
  const root = await mkdtemp(join(tmpdir(), "organize-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "EX");
  await mkdir(folder);
  const source = { label: "Travel", value: "I live in Perth. I want to travel in May for AUD 500. I dislike night flights." };
  const file = (kind: string) => join(folder, "EX-" + kind + ".json");
  const save = (kind: string, data: object) => writeFile(file(kind), JSON.stringify({ identity_id: "EX", ...data }));
  await save("identity", { details: [source, { label: "Pets", value: "Two cats" }] });
  await save("relations", { relations: [] });
  await save("properties", { preferences: [] });
  const before = await readProfile(folder, "EX");
  const items = [
    { kind: "attribute", label: "Residence", value: "Perth", sources: [1] },
    { kind: "goal", label: "Trip", value: "Travel in May for AUD 500.", sources: [2] },
    { kind: "dislike", label: "Night flights", value: "I dislike night flights.", sources: [3] }
  ];
  for (const bad of [items.slice(1), [...items, { ...items[1], value: "AUD 900" }],
    [{ ...items[0], value: source.value }, ...items.slice(1)], [...items, { ...items[0], sources: [4] }]]) {
    assert.throws(() => planOrganization(before, 0, { items: bad }), { status: 422 });
  }
  const run = (input: object) => organizeProfile(folder, "EX", input, () => ({ complete: async () => ({ changes: [{ type: "split", attribute: 1, items: [...items, ...items] }] }) }));
  const preview = () => run({ revision: before.identity_revision });
  const first = await preview();
  assert.deepEqual(await readProfile(folder, "EX"), before);
  await save("properties", { preferences: [], concurrent: true });
  await assert.rejects(run({ token: first.token }), { status: 412 });
  assert.equal((await readProfile(folder, "EX")).identity_revision, before.identity_revision);
  await assert.rejects(readFile(file("organizer-sources")), { code: "ENOENT" });
  let attempts = 0;
  const draft = await organizeProfile(folder, "EX", { revision: before.identity_revision }, () => ({
    complete: async () => ({ changes: [{ type: "split", attribute: 1, items: ++attempts === 1 ? items.slice(1) : items }] })
  }));
  assert.equal(attempts, 2);
  await run({ token: draft.token });
  await assert.rejects(run({ token: draft.token }), { status: 409 });
  const after = await readProfile(folder, "EX");
  assert.deepEqual(JSON.parse(await readFile(file("organizer-sources"), "utf8")), [source]);
  assert.deepEqual((after.profile.identity as Identity).details, [{ label: "Pets", value: "Two cats" }, { label: "Residence", value: "Perth" }]);
  const prefs = after.profile.properties.preferences;
  assert.equal(prefs.length, 2);
  assert.equal(prefs[0].want_type, "goal");
  assert.deepEqual(prefs[1].personas, [{ persona: "", affinity: -1 }]);
});

test("whole review without attributes preserves sources, updates both queues and requires separate approval", async t => {
  const root = await mkdtemp(join(tmpdir(), "organize-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "EX");
  await mkdir(folder);
  const save = (kind: string, data: object) => writeFile(join(folder, "EX-" + kind + ".json"), JSON.stringify({ identity_id: "EX", ...data }));
  await save("identity", { name: "Example" });
  await save("relations", { relations: [] });
  const pref = (keyword: string, definition: string) => ({
    preference_id: randomUUID(), keyword, definition, kind: "interest", personas: [{ persona: "", affinity: 1 }]
  });
  const preferences = [pref("Golf","I like golf."),pref("Golfing","I like golf."),pref("Tea","Tea before noon only.")];
  await save("properties", { preferences });
  await applyChatQuestions(folder,"EX",[], "When do you like tea?");
  await applyChatQuestions(folder,"EX",[], "Which clubs do you like?");
  const revision = (await readProfile(folder,"EX")).identity_revision;
  const run = (changes: object[], token?: string) => organizeProfile(folder, "EX", { revision, token }, () => ({
    complete: async () => ({ changes })
  }));
  await assert.rejects(run([{ type: "resolve", question: 1, preference: 3, quote: "After noon" }]), { status: 422 });
  await assert.rejects(run([{ type: "merge", preferences: [1,1] }]), { status: 422 });
  await assert.rejects(run([{ type: "merge", preferences: [1,3] }]), { status: 422 });
  const rec = { type: "recommend", preference: 3, kind: "like", label: "Tea", value: "I like tea only before noon.", reason: "Clarify the time limit." };
  const discuss = { type: "discuss", text: "Which tea do you prefer?", reason: "Unclear type." };
  const preview = await run([
    { type: "merge", preferences: [1,2] }, rec, discuss,
    { type: "priority", question: 2, priority: 2, reason: "Related to golf." },
    { type: "resolve", question: 1, preference: 3, quote: "Tea before noon only." }
  ]);
  assert.equal(preview.rows?.length, 5);
  assert.equal((await readBuddyMemory(folder,"EX")).memory.proposals.length, 0);
  await run([],preview.token);
  const saved = (await readProfile(folder,"EX")).profile.properties.preferences;
  assert.equal(saved.length,4);
  assert.equal(saved[0].superseded_by,saved[3].preference_id);
  assert.equal(saved[1].superseded_by,saved[3].preference_id);
  assert.deepEqual(saved[2],preferences[2]);
  const rows = missingInfoRows((await readMissingInfo(folder,"EX")).data);
  assert.equal(rows[0].status,"resolved");
  assert.equal(rows[1].priority,2);
  assert.equal(rows[2].question,discuss.text);
  assert.equal((await run([{ ...rec, preference: 1 },discuss])).rows?.length,0);
  const next = await run([{ type: "priority", recommendation: 1, priority: 2, reason: "Related to open question." }]);
  await run([],next.token);
  const [proposal] = (await readBuddyMemory(folder,"EX")).memory.proposals;
  assert.equal(proposal.priority,2);
  assert.equal(proposal.status,"pending");
  await new BuddyService().approve(folder,"EX",{ ...proposal, confirmed: true });
  const approved = (await readProfile(folder,"EX")).profile.properties.preferences;
  assert.ok(approved.some(p => p.definition === rec.value));
});

test("misclassified facts move only after approval with reversible provenance", async t => {
  const root = await mkdtemp(join(tmpdir(), "organizer-fact-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { createFixtureProfile } = await import("./repository.ts");
  const p = { preference_id: randomUUID(), kind: "interest", keyword: "Work", definition: "I am an engineer.", personas: [{ persona: "", affinity: 1 }] };
  await createFixtureProfile({ external_id: "EX", identity: { name: "Example" }, properties: { preferences: [p] }, relations: { relations: [] } }, root);
  const folder = join(root, "EX");
  const before = await readProfile(folder, "EX");
  const run = (token?: string) => organizeProfile(folder, "EX", { revision: before.identity_revision, token }, () => ({
    complete: async () => ({ changes: [{ type: "attribute", preference: 1, label: "Occupation", reason: "Current job" }] })
  }));
  const preview = await run();
  assert.deepEqual(await readProfile(folder, "EX"), before);
  await run(preview.token);
  const after = await readProfile(folder, "EX");
  assert.equal(after.profile.properties.preferences.length, 0);
  assert.equal((after.profile.identity as Identity).details?.[0].value, p.definition);
  assert.equal(JSON.parse(await readFile(join(folder, "EX-organizer-sources.json"), "utf8"))[0].preference.preference_id, p.preference_id);
});

test("moving a question takes precedence over reprioritizing it and does not duplicate an open gap", async t => {
  const root = await mkdtemp(join(tmpdir(), "organizer-gap-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { createFixtureProfile } = await import("./repository.ts");
  await createFixtureProfile({ external_id: "EX", identity: { name: "Example" },
    properties: { preferences: [] }, relations: { relations: [] } }, root);
  const folder = join(root, "EX");
  const snapshot = await readProfile(folder, "EX");
  const question = "Do you like studying French?";
  await applyChatQuestions(folder, "EX", [], question);
  await updateBuddyMemory(folder, "EX", memory => {
    memory.proposals.push({ proposal_id: randomUUID(), category: "like", status: "pending", created_at: new Date().toISOString(),
      conversation_id: "test", request_id: randomUUID(), revision: snapshot.revision, reason: "Clarify", evidence: "French",
      similar: [], preference: { keyword: "French", definition: question, kind: "interest", personas: [{ persona: "", affinity: 1 }] } });
  });
  const run = (token?: string) => organizeProfile(folder, "EX", { revision: snapshot.identity_revision, token }, () => ({
    complete: async () => ({ changes: [{ type: "priority", recommendation: 1, priority: 2, reason: "Recurring topic" }] })
  }));
  const draft = await run();
  assert.equal(draft.rows?.[0].title, "Move question to Missing Info");
  await run(draft.token);
  assert.equal((await readBuddyMemory(folder, "EX")).memory.proposals[0].status, "resolved");
  assert.equal(missingInfoRows((await readMissingInfo(folder, "EX")).data).length, 1);
  assert.equal((await readProfile(folder,"EX")).profile.properties.preferences.length, 0);
});
