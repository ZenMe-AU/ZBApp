import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { appendTwinEvent } from "./twin-events.ts";
import { createFixtureProfile, readProfile } from "./repository.ts";
import { readBuddyMemory } from "./buddy-memory.ts";
import { missingInfoRows, readMissingInfo } from "./missing-info.ts";

test("twin events append questions and pending suggestions only, preserving source records", async t => {
  const root = await mkdtemp(join(tmpdir(), "twin-append-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "EX");
  const preference_id = randomUUID();
  await createFixtureProfile({ external_id: "EX", identity: { name: "Example" }, properties: { preferences: [
    { preference_id, keyword: "Coffee", definition: "I like coffee.", kind: "interest", personas: [{ persona: "", affinity: 1 }] }
  ] }, relations: { relations: [] } }, root);
  const before = await readProfile(folder, "EX");
  const event = { scope: "research", question: "Do they prefer decaf?", status: "insufficient_info", reply: "Unknown.",
    questions: ["How do you like your coffee?"], recommendation: { source_id: "preference:" + preference_id, definition: "I enjoy coffee.", reason: "Clarify wording" } };
  await assert.rejects(appendTwinEvent(folder, "EX", { ...event, delete: true }), { status: 400 });
  await assert.rejects(appendTwinEvent(folder, "EX", { ...event, recommendation: { ...event.recommendation, source_id: "identity:age" } }), { status: 400 });
  await appendTwinEvent(folder, "EX", event);
  await appendTwinEvent(folder, "EX", event);
  const rows = missingInfoRows((await readMissingInfo(folder, "EX")).data);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].request_count, 2);
  assert.equal(rows[0].priority, 2);
  const { memory } = await readBuddyMemory(folder, "EX");
  assert.deepEqual(memory.proposals.map(p => p.status), ["pending"]);
  assert.deepEqual((await readProfile(folder, "EX")).profile, before.profile);
  const lines = (await readFile(join(folder,"EX-twin-history.jsonl"), "utf8")).trim().split("\n");
  assert.equal(lines.length, 2);
  assert.equal(JSON.parse(lines[0]).reply, event.reply);
});

test("unavailable learning queue does not erase the interaction or modify confirmed facts", async t => {
  const root = await mkdtemp(join(tmpdir(), "twin-queue-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureProfile({ external_id: "EX", identity: { name: "Example" },
    properties: { preferences: [] }, relations: { relations: [] } }, root);
  const folder = join(root, "EX");
  const before = await readProfile(folder, "EX");
  await mkdir(join(folder, "EX-missing-info.json"));
  await assert.rejects(appendTwinEvent(folder, "EX", { scope: "research", question: "Does this person like music?",
    reply: "Unknown.", status: "insufficient_info", questions: ["Do you enjoy music?"] }));
  const history = JSON.parse(await readFile(join(folder, "EX-twin-history.jsonl"), "utf8"));
  assert.equal(history.reply, "Unknown.");
  await rm(join(folder, "EX-missing-info.json"), { recursive: true });
  assert.deepEqual((await readProfile(folder, "EX")).profile, before.profile);
});

test("a retried Twin event preserves declarative gap provenance without adding another Missing Info source", async t => {
  const root = await mkdtemp(join(tmpdir(), "twin-event-retry-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createFixtureProfile({ external_id: "EX", identity: { name: "Example" },
    properties: { preferences: [] }, relations: { relations: [] } }, root);
  const folder = join(root, "EX"), event_id = randomUUID().toUpperCase(), normalizedEventId = event_id.toLowerCase();
  const event = { event_id, scope: "preview", question: "Would they sell their car?", reply: "That is not recorded.", status: "uncertain",
    questions: ["Do you own this car or want to sell it?"], gaps: [{ question: "Do you own this car or want to sell it?",
      missing_information: "Whether this person owns this car or wants to sell it.", reason: "Needed to assess the scenario." }] };
  const first = await appendTwinEvent(folder, "EX", event);
  const second = await appendTwinEvent(folder, "EX", event);
  assert.equal(first.request_id, normalizedEventId);
  assert.equal(second.request_id, normalizedEventId);
  const saved = await readMissingInfo(folder, "EX");
  assert.equal(missingInfoRows(saved.data).length, 1);
  assert.equal(missingInfoRows(saved.data)[0].request_count, 1);
  assert.equal(saved.data.questions[0].missing_information, event.gaps[0].missing_information);
  assert.deepEqual(saved.data.questions[0].source, { kind: "twin_event", event_id: normalizedEventId });
});
