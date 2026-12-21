/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readMatchingProfile, createFixtureProfile, deleteProfile, readProfile } from "./repository.ts";
import { readTwinSource } from "./twin-source.ts";

test("twin source is fresh, scoped, read-only and excludes private Buddy/contact/test state", async t => {
  const root = await mkdtemp(join(tmpdir(), "qff-twin-source-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const pref = { preference_id: "11111111-1111-4111-8111-111111111111", keyword: "Sports cars", definition: "Enjoys lightweight sports cars.", kind: "interest", personas: [{ persona: "", affinity: 0.8 }] };
  await createFixtureProfile({ external_id: "DT", identity: { name: "Synthetic Taylor", summary: "PRIVATE_PROFILE_DETAIL", details: [{ label: "Private", value: "PRIVATE_CUSTOM_DETAIL" }] },
    properties: { preferences: [pref, { ...pref, preference_id: "22222222-2222-4222-8222-222222222222", definition: "SUPERSEDED_TEXT", superseded_by: pref.preference_id }] },
    relations: { relations: [{ contact_ref: "OT", topics_private: ["Finances"], topics_shared: [] }] } }, root);
  const folder = join(root, "DT"), file = (kind: string) => join(folder, `DT-${kind}.json`);
  await writeFile(file("buddy"), "PRIVATE_BUDDY_SENTINEL");
  await writeFile(file("test-context"), JSON.stringify({ narrative: "PRIVATE_TEST_NARRATIVE" }));
  const initial = await readTwinSource(folder, "DT");
  assert.equal(initial.sources.length, 2);
  assert.deepEqual(initial.private_topics, ["Finances"]);
  assert.doesNotMatch(JSON.stringify(initial), /PRIVATE_|SUPERSEDED/);
  const withProfile = await readTwinSource(folder, "DT", true);
  assert.match(JSON.stringify(withProfile), /PRIVATE_PROFILE_DETAIL/);
  assert.match(JSON.stringify(withProfile), /PRIVATE_CUSTOM_DETAIL/);
  assert.doesNotMatch(JSON.stringify(withProfile), /BUDDY_SENTINEL|TEST_NARRATIVE/);
  const beforeIdentity = await readFile(file("identity"), "utf8");
  const observation = { input_id: "33333333-3333-4333-8333-333333333333", identity_id: "DT", input_type: "observation", source_identity_id: "dealer-example", source_type: "service", content: "Asked about Volkswagen service costs.", created_at: "2026-12-01T00:00:00Z", status: "received", confidence: 0.6 };
  const snapshot = await readProfile(folder, "DT");
  const input = { version: 1, identity_id: "DT", inputs: [observation, { ...observation, input_id: "44444444-4444-4444-8444-444444444444", status: "rejected", content: "REJECTED_TEXT" }] };
  await writeFile(file("input"), JSON.stringify(input));
  const latest = await readTwinSource(folder, "DT");
  assert.notEqual(latest.input_revision, initial.input_revision);
  assert.equal(latest.identity_revision, initial.identity_revision);
  assert.equal(latest.sources.at(-1)?.kind, "observation");
  assert.equal(latest.sources.at(-1)?.source_identity_id, "dealer-example");
  assert.doesNotMatch(JSON.stringify(latest), /REJECTED_TEXT/);
  const research = await readTwinSource(folder, "DT", "research");
  assert.deepEqual(research.sources.map(s => s.research_kind), ["interest"]);
  assert.doesNotMatch(JSON.stringify(research), /PRIVATE_|SUPERSEDED|dealer-example|Finances/);
  assert.equal(await readFile(file("identity"), "utf8"), beforeIdentity);
  await assert.rejects(deleteProfile(folder, "DT", snapshot.profile_revision), { status: 412 });
  for (const change of [{ identity_id: "OTHER" }, { source_identity_id: "DT" }, { confidence: 2 }, { created_at: "not-a-date" }]) {
    await writeFile(file("input"), JSON.stringify({ ...input, inputs: [{ ...observation, ...change }] }));
    await assert.rejects(readTwinSource(folder, "DT"), { status: 422 });
  }
  await rm(file("input"));
  await symlink(file("identity"), file("input"));
  await assert.rejects(readTwinSource(folder, "DT"), { status: 422 });
  await assert.rejects(readTwinSource(folder, "OTHER"), { status: 404 });
});

test("active interests, wishes and goals retain their kinds in matching and external research", async t => {
  const root = await mkdtemp(join(tmpdir(), "qff-research-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const preferences = ["interest", "goal", "wish", "value", "boundary"].map((type, i) => ({
    preference_id: crypto.randomUUID(), keyword: type, definition: i < 3 ? "Allowed" : "EXCLUDED",
    kind: ["goal", "wish"].includes(type) ? "want" : type,
    ...(["goal", "wish"].includes(type) ? { want_type: type } : {}),
    personas: [{ persona: "", affinity: i ? 1 : -1 }],
  }));
  await createFixtureProfile({ external_id: "EX", identity: { name: "Example", occupation: "EXCLUDED" },
    properties: { preferences }, relations: { relations: [] } }, root);
  const folder = join(root, "EX");
  const matching = await readMatchingProfile(folder, "EX");
  const research = await readTwinSource(folder, "EX", "research");
  assert.deepEqual(matching.profile.properties.preferences.map(p => p.keyword), ["interest", "goal", "wish"]);
  assert.deepEqual(research.sources.map(s => s.research_kind), ["interest", "goal", "wish"]);
  assert.doesNotMatch(JSON.stringify([matching, research]), /EXCLUDED/);
  assert.match(JSON.stringify(await readTwinSource(folder, "EX", true)), /EXCLUDED/);
  assert.equal((await readProfile(folder, "EX")).profile.properties.preferences.length, 5);
});
