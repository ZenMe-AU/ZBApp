import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createFixtureProfile, resolveProfileFolder, readProfile, updateIdentity, deletePreference, deleteProfile } from "./repository.ts";
import { registerExpertQuestions, readMissingInfo, recordMissingInfo, submitMissingInfo, prepareMissingInfo, rewriteMissingQuestion, organiseMissingInfo, missingInfoView, postponeMissingInfo, listMissingInfoQuestions, buddyMissingInfoContext } from "./missing-info.ts";
import { BuddyService } from "./buddy.ts";
import type { ProfileSnapshot } from "./contracts.ts";

async function setup(t: { after(fn: () => Promise<unknown>): void }) {
  const root = await mkdtemp(join(tmpdir(), "qff-missing-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const id of ["TEST", "OTHER"]) await createFixtureProfile({ external_id: id, identity: { name: id }, properties: { preferences: [] }, relations: { relations: [] } }, root);
  const folder = await resolveProfileFolder("TEST", root), other = await resolveProfileFolder("OTHER", root);
  return { folder, other, root, q1: randomUUID(), q2: randomUUID(), q3: randomUUID() };
}
const groupsFor = (ids: string[]) => [{ title: "Animals and animal interaction", question_ids: ids, summary_questions: [{ question: "Which animals do you like?", question_ids: ids.slice(0, 1) }, ...(ids.length > 1 ? [{ question: "Would you enjoy working with animals?", question_ids: ids.slice(1) }] : [])] }];

test("Missing Info explanations persist through preparation, retries and reload without rewriting the first reason", async t => {
  const { folder, q1 } = await setup(t);
  const input = { question_id: q1, question: "Which school did you attend?", missing_information: "School attended", reason: "The available profile does not record a school." };
  let calls = 0;
  const provider = { async complete() { calls++; return { question: input.question }; } };
  await submitMissingInfo(folder, "TEST", input, provider);
  await submitMissingInfo(folder, "TEST", { ...input, reason: "A different generated explanation" }, provider);
  const saved = JSON.parse(await readFile(join(folder, "TEST-missing-info.json"), "utf8"));
  assert.equal(saved.questions.length, 1);
  assert.equal(saved.questions[0].missing_information, input.missing_information);
  assert.equal(saved.questions[0].reason, input.reason);
  assert.equal((await missingInfoView(folder, "TEST")).data.questions[0].reason, input.reason);
  assert.equal(calls, 1);
});

test("legacy explanations remain absent unless supplied; edits clear stale explanations and invalid input preserves the file", async t => {
  const { folder, q1 } = await setup(t);
  const input = { question_id: q1, question: "Which sport do you like?" };
  await recordMissingInfo(folder, "TEST", input);
  const original = (await readMissingInfo(folder, "TEST")).data.questions[0];
  assert.equal(original.reason, undefined);
  const details = { missing_information: "Preferred sport", reason: "No preferred sport is recorded." };
  await recordMissingInfo(folder, "TEST", { ...input, ...details });
  const saved = await readMissingInfo(folder, "TEST");
  assert.equal(saved.data.questions[0].reason, details.reason);
  assert.equal(saved.data.questions[0].updated_at, original.updated_at);
  for (const invalid of [{ reason: "alone" }, { missing_information: "only" }, { ...details, reason: " " }, { ...details, reason: "x".repeat(1001) }, { ...details, missing_information: 42 }]) {
    await assert.rejects(recordMissingInfo(folder, "TEST", { ...input, ...invalid }), { status: 400 });
    assert.equal((await readMissingInfo(folder, "TEST")).revision, saved.revision);
  }
  await recordMissingInfo(folder, "TEST", { ...input, question: "Which school did you attend?" });
  assert.equal((await readMissingInfo(folder, "TEST")).data.questions[0].reason, undefined);
});

test("Dashboard Chat provenance survives rewriting and retries without changing another owner", async t => {
  const { folder, other, q1 } = await setup(t);
  const source = { kind: "dashboard_chat", run_id: "synthetic.chat.md", message_id: randomUUID() };
  const input = { question_id: q1, question: "Which school did this person attend?", source };
  let calls = 0;
  const provider = { async complete() { calls++; return { question: "Which school did you attend?" }; } };
  await submitMissingInfo(folder, "TEST", input, provider);
  await submitMissingInfo(folder, "TEST", input, provider);
  const data = (await readMissingInfo(folder, "TEST")).data;
  assert.equal(calls, 1); assert.equal(data.questions.length, 1);
  assert.deepEqual(data.questions[0].source, source);
  assert.equal(data.questions[0].question, input.question);
  assert.deepEqual(data.buddy_questions?.[0].source_ids, [q1]);
  await assert.rejects(recordMissingInfo(folder, "TEST", { ...input, source: { ...source, run_id: "different" } }), { status: 409 });
  await assert.rejects(recordMissingInfo(folder, "TEST", { ...input, source: { ...source, message_id: "invalid" } }), { status: 400 });
  await assert.rejects(recordMissingInfo(other, "TEST", input), { status: 404 });
  assert.equal((await readMissingInfo(other, "OTHER")).data.questions.length, 0);
});

test("identity-owned JSON retains original questions, deduplicates polling and rejects cross-owner access", async t => {
  const { folder, other, q1 } = await setup(t);
  assert.equal((await readMissingInfo(folder, "TEST")).data.questions.length, 0);
  await recordMissingInfo(folder, "TEST", { question_id: q1, question: "What animals do you like?" });
  const first = await readMissingInfo(folder, "TEST");
  await recordMissingInfo(folder, "TEST", { question_id: q1, question: "What animals do you like?" });
  assert.deepEqual((await readMissingInfo(folder, "TEST")).data, first.data);
  assert.equal((await readMissingInfo(other, "OTHER")).data.questions.length, 0);
  await assert.rejects(recordMissingInfo(other, "TEST", { question_id: q1, question: "bad" }), { status: 404 });
  await assert.rejects(recordMissingInfo(folder, "TEST", { question_id: "../OTHER", question: "bad" }), { status: 400 });
  assert.equal((await stat(join(folder, "TEST-missing-info.json"))).mode & 0o777, 0o600);
  assert.equal(JSON.parse(await readFile(join(folder, "TEST-missing-info.json"), "utf8")).questions[0].question, "What animals do you like?");
});

test("semantic grouping preserves originals, priority uses distinct unresolved questions, and later suppresses asking", async t => {
  const { folder, q1, q2, q3 } = await setup(t);
  for (const [question_id, question] of [[q1, "What animals do you like?"], [q2, "Would you enjoy working in a pet shelter?"], [q3, "Where do you live?"]]) {
    await recordMissingInfo(folder, "TEST", { question_id, question });
  }
  await organiseMissingInfo(folder, "TEST", { async complete(_prompt, input) {
    const data = input as { owner_identity_id: string; confirmed_facts: Record<string, string> };
    assert.equal(data.owner_identity_id, "TEST"); assert(!JSON.stringify(data).includes("OTHER"));
    return { groups: [...groupsFor([q1, q2]), { title: "Location", question_ids: [q3], summary_questions: [{ question: "Which city do you live in?", question_ids: [q3] }] }], resolutions: [] };
  } });
  const view = await missingInfoView(folder, "TEST");
  assert.equal(view.groups[0].priority, 2); assert.equal(view.groups[0].questions.length, 2);
  assert.equal(view.needs_review, false);
  await postponeMissingInfo(folder, "TEST", [q1, q2]);
  assert.deepEqual((await missingInfoView(folder, "TEST")).groups[0].eligible_question_ids, []);
  assert.equal((await missingInfoView(folder, "TEST")).groups[0].status, "open");
  await assert.rejects(postponeMissingInfo(folder, "TEST", [randomUUID()]), { status: 404 });
});

test("human approval is required; only supported original questions resolve and deletion reopens them", async t => {
  const { folder, other, q1, q2 } = await setup(t);
  for (const [question_id, question] of [[q1, "What animals do you like?"], [q2, "Would you enjoy working with animals?"]]) await recordMissingInfo(folder, "TEST", { question_id, question });
  const buddy = new BuddyService();
  const analyse = { async complete(_prompt: string, input: unknown) {
    const facts = (input as { confirmed_facts: Record<string, string> }).confirmed_facts;
    const source = Object.keys(facts).find(k => k.startsWith("preference."));
    return { groups: groupsFor([q1, q2]), resolutions: source ? [{ question_id: q1, evidence: [{ source, quote: "I love dogs." }] }] : [] };
  } };
  const reply = await buddy.chat(folder, "TEST", { request_id: randomUUID(), message: "I love dogs." }, { async complete(prompt, input) {
    if ((input as { confirmed_facts?: unknown }).confirmed_facts) return analyse.complete(prompt, input);
    return { reply: "You can review this preference before saving it.", suggestions: [{ category: "like", keyword: "Dogs", definition: "I love dogs.", evidence: "I love dogs.", reason: "Your stated preference.", affinity: 0.5, context: "" }] };
  } });
  assert.equal(reply.proposals.length, 1);
  await organiseMissingInfo(folder, "TEST", analyse, true);
  assert.equal((await missingInfoView(folder, "TEST")).groups[0].status, "open");
  const p = reply.proposals[0];
  await assert.rejects(buddy.approve(folder, "TEST", { proposal_id: p.proposal_id, confirmed: false }), { status: 400 });
  const receipt = await buddy.approve(folder, "TEST", { proposal_id: p.proposal_id, revision: p.revision, confirmed: true, category: p.category, preference: p.preference });
  await organiseMissingInfo(folder, "TEST", analyse);
  const resolved = await missingInfoView(folder, "TEST");
  assert.equal(resolved.groups[0].status, "partial");
  assert.deepEqual(resolved.groups[0].summary_questions, ["Would you enjoy working with animals?"]);
  assert.equal(resolved.data.questions.find(q => q.question_id === q1)?.status, "resolved");
  assert.equal(resolved.data.questions.find(q => q.question_id === q2)?.status, "open");
  assert.equal((await readMissingInfo(other, "OTHER")).data.questions.length, 0);
  const profile = await readProfile(folder, "TEST") as unknown as ProfileSnapshot;
  assert("preference_id" in receipt);
  await deletePreference(folder, "TEST", receipt.preference_id, profile.revision);
  assert.equal((await missingInfoView(folder, "TEST")).needs_review, true);
  await organiseMissingInfo(folder, "TEST", analyse);
  assert.equal((await missingInfoView(folder, "TEST")).groups[0].status, "open");
});

test("invalid citations, omitted originals, provider failures and concurrent arrivals preserve the queue", async t => {
  const { folder, q1, q2 } = await setup(t);
  await recordMissingInfo(folder, "TEST", { question_id: q1, question: "Favourite sport?" });
  const original = (await readMissingInfo(folder, "TEST")).data;
  for (const output of [
    { groups: [], resolutions: [] },
    { groups: groupsFor([q1]), resolutions: [{ question_id: q1, evidence: [{ source: "identity.name", quote: "Swimming" }] }] },
    { groups: groupsFor([q1]), resolutions: [{ question_id: q1, evidence: [{ source: "contact.OTHER", quote: "Dogs" }] }] },
  ]) {
    await assert.rejects(organiseMissingInfo(folder, "TEST", { async complete() { return output; } }), { status: 502 });
    assert.deepEqual((await readMissingInfo(folder, "TEST")).data, original);
  }
  await assert.rejects(organiseMissingInfo(folder, "TEST", { async complete() { throw new Error("offline"); } }));
  await assert.rejects(organiseMissingInfo(folder, "TEST", { async complete() {
    await recordMissingInfo(folder, "TEST", { question_id: q2, question: "Favourite food?" });
    return { groups: groupsFor([q1]), resolutions: [] };
  } }), { status: 409 });
  assert.equal((await readMissingInfo(folder, "TEST")).data.questions.length, 2);
});

test("saved personal fields resolve through existing profile edits", async t => {
  const { folder, q1 } = await setup(t);
  await recordMissingInfo(folder, "TEST", { question_id: q1, question: "Where do you live?" });
  const profile = await readProfile(folder, "TEST") as unknown as ProfileSnapshot;
  await updateIdentity(folder, "TEST", profile.identity_revision, { name: "TEST", location: "Brisbane" });
  await organiseMissingInfo(folder, "TEST", { async complete() { return { groups: [{ title: "Location", question_ids: [q1], summary_questions: [{ question: "Where do you live?", question_ids: [q1] }] }],
    resolutions: [{ question_id: q1, evidence: [{ source: "identity.location", quote: "Brisbane" }] }] }; } });
  assert.equal((await missingInfoView(folder, "TEST")).groups[0].status, "resolved");
});

test("ordinary chat sees relevant questions but only dedicated mode initiates review", async t => {
  const { folder, q1 } = await setup(t);
  await recordMissingInfo(folder, "TEST", { question_id: q1, question: "Favourite sport?" });
  let mayAsk = false, groups: unknown[] = [];
  const provider = { async complete(_prompt: string, input: unknown) {
    const data = input as { confirmed_facts?: unknown; missing_info: { may_ask: boolean; groups: { eligible_question_ids: string[] }[] } };
    if (data.confirmed_facts) return { groups: [{ title: "Sports", question_ids: [q1], summary_questions: [{ question: "Which sport do you enjoy?", question_ids: [q1] }] }], resolutions: [] };
    mayAsk = data.missing_info.may_ask; groups = data.missing_info.groups;
    return { reply: mayAsk ? "Which sport do you enjoy?" : "We can leave that for later.", suggestions: [], missing_info_question_ids: mayAsk ? [q1] : [] };
  } };
  const buddy = new BuddyService();
  await organiseMissingInfo(folder, "TEST", provider);
  await buddy.chat(folder, "TEST", { request_id: randomUUID(), message: "Hello" }, provider);
  assert.equal(mayAsk, false); assert.equal(groups.length, 1);
  const first = await buddy.chat(folder, "TEST", { request_id: randomUUID(), purpose: "missing_info", message: "Let's discuss my sports interests." }, provider);
  assert.equal(mayAsk, true); assert.equal(groups.length, 1);
  assert.deepEqual((await missingInfoView(folder, "TEST")).groups[0].eligible_question_ids, []);
  await buddy.chat(folder, "TEST", { request_id: randomUUID(), conversation_id: first.conversation_id, message: "Later, please." }, provider);
  assert.equal(mayAsk, true); // The dedicated mode persists; refusal is part of the conversation context.
  assert.equal((await readMissingInfo(folder, "TEST")).data.questions[0].status, "open");
  assert.equal((await buddy.memory(folder, "TEST")).memory.conversations.find(c => c.conversation_id === first.conversation_id)?.purpose, "missing_info");
});

test("new missing questions invalidate whole-profile delete revisions", async t => {
  const { folder, q1 } = await setup(t);
  const before = await readProfile(folder, "TEST");
  await recordMissingInfo(folder, "TEST", { question_id: q1, question: "Favourite sport?" });
  await assert.rejects(deleteProfile(folder, "TEST", before.profile_revision), { status: 412 });
  assert.equal((await readMissingInfo(folder, "TEST")).data.questions.length, 1);
});

test("Buddy profile updates need approval, preserve other fields, and recover idempotently without touching another identity", async t => {
  const { folder, other } = await setup(t);
  const buddy = new BuddyService();
  const otherBefore = await readProfile(other, "OTHER");
  const response = await buddy.chat(folder, "TEST", { request_id: randomUUID(), message: "I live in Brisbane." }, { async complete() {
    return { reply: "Review your city before saving it.", suggestions: [], identity_updates: [{ field: "location", value: "Brisbane", evidence: "I live in Brisbane.", reason: "Your stated city." }] };
  } });
  const p = response.proposals[0]; assert.equal(p.proposal_type, "identity_update");
  assert.equal((await readProfile(folder, "TEST") as unknown as ProfileSnapshot).profile.identity.location, undefined);
  await assert.rejects(buddy.approve(folder, "TEST", { proposal_id: p.proposal_id, confirmed: false }), { status: 400 });
  await assert.rejects(buddy.approve(other, "OTHER", { proposal_id: p.proposal_id, revision: p.revision, confirmed: true }), { status: 400 });
  await buddy.archive(folder, "TEST", p.proposal_id);
  assert.equal((await readProfile(folder, "TEST") as unknown as ProfileSnapshot).profile.identity.location, undefined);
  await buddy.restore(folder, "TEST", p.proposal_id);
  const latest = await buddy.review(folder, "TEST", p.proposal_id);
  const approval = { proposal_id: p.proposal_id, revision: latest.revision, confirmed: true, identity_value: "Brisbane" };
  const receipt = await buddy.approve(folder, "TEST", approval);
  assert.deepEqual(await new BuddyService().approve(folder, "TEST", approval), receipt);
  const saved = await readProfile(folder, "TEST") as unknown as ProfileSnapshot;
  assert.equal(saved.profile.identity.location, "Brisbane"); assert.equal(saved.profile.identity.name, "TEST");
  assert.equal(saved.profile.properties.preferences.length, 0);
  assert.deepEqual(await readProfile(other, "OTHER"), otherBefore);
});

test("fabricated profile evidence and stale approval never change personal information", async t => {
  const { folder } = await setup(t);
  const buddy = new BuddyService();
  const provider = (evidence: string) => ({ async complete() { return { reply: "Review first.", suggestions: [], identity_updates: [{ field: "location", value: "Brisbane", evidence, reason: "City." }] }; } });
  const failed = await buddy.chat(folder, "TEST", { request_id: randomUUID(), message: "Hello" }, provider("I live in Brisbane."));
  assert.equal(failed.error, undefined);
  assert.equal(failed.reply, "Review first.");
  assert.match(failed.notice!, /couldn't confirm whether/);
  assert.equal(failed.proposals.length, 0);
  const reply = await buddy.chat(folder, "TEST", { request_id: randomUUID(), message: "I live in Brisbane." }, provider("I live in Brisbane."));
  const p = reply.proposals[0], before = await readProfile(folder, "TEST");
  await updateIdentity(folder, "TEST", before.identity_revision, { location: "Sydney" });
  await assert.rejects(buddy.approve(folder, "TEST", { proposal_id: p.proposal_id, revision: p.revision, confirmed: true }), { status: 412 });
  assert.equal((await readProfile(folder, "TEST") as unknown as ProfileSnapshot).profile.identity.location, "Sydney");
});


test("paged generated questions preserve answered wording, support filters and never expose raw requests", async t => {
  const { folder, other, q1, q2 } = await setup(t);
  for (const question_id of [q1, q2]) await recordMissingInfo(folder, "TEST", { question_id, question: "PRIVATE ORIGINAL REQUEST" });
  const summaries = [{ question: "What do you enjoy about animals?", question_ids: [q1, q2] }, { question: "Which animals do you like?", question_ids: [q1] }];
  await organiseMissingInfo(folder, "TEST", { async complete() {
    return { groups: [{ title: "INTERNAL GROUP", question_ids: [q1, q2], summary_questions: summaries }], resolutions: [] };
  } });
  const page = await listMissingInfoQuestions(folder, "TEST", new URLSearchParams("limit=1"));
  assert.equal(page.total, 2); assert.equal(page.rows.length, 1); assert.equal(page.rows[0].priority, 2);
  assert.equal(page.rows[0].request_count, 2);
  assert(!JSON.stringify(page).includes("PRIVATE ORIGINAL")); assert(!JSON.stringify(page).includes("INTERNAL GROUP"));
  assert.equal((await listMissingInfoQuestions(folder, "TEST", new URLSearchParams("offset=1&limit=1"))).rows[0].priority, 1);
  assert.equal((await listMissingInfoQuestions(folder, "TEST", new URLSearchParams("search=WHICH"))).total, 1);
  await organiseMissingInfo(folder, "TEST", { async complete() {
    return { groups: [{ title: "INTERNAL GROUP", question_ids: [q1, q2], summary_questions: [] }],
      resolutions: [q1, q2].map(question_id => ({ question_id, evidence: [{ source: "identity.name", quote: "TEST" }] })) };
  } }, true);
  assert.equal((await listMissingInfoQuestions(folder, "TEST", new URLSearchParams())).total, 0);
  const answered = await listMissingInfoQuestions(folder, "TEST", new URLSearchParams("status=resolved"));
  assert.equal(answered.total, 2); assert(answered.rows.every(q => q.last_answered && q.status === "resolved"));
  assert.equal(answered.rows[0].question, page.rows[0].question);
  const context = await buddyMissingInfoContext(folder, "TEST", page.rows[0].id);
  assert.equal(context.groups.length, 1); assert.equal(context.groups[0].selected, true);
  for (const query of ["limit=101", "offset=-1", "sort=source_ids", "status=anything", "direction=other"]) {
    await assert.rejects(listMissingInfoQuestions(folder, "TEST", new URLSearchParams(query)), { status: 400 });
  }
  await assert.rejects(listMissingInfoQuestions(other, "TEST", new URLSearchParams()), { status: 404 });
  assert.equal((await listMissingInfoQuestions(other, "OTHER", new URLSearchParams())).total, 0);
  await assert.rejects(new BuddyService().chat(other, "OTHER", { request_id: randomUUID(), message: "Discuss", purpose: "missing_info", missing_question_id: page.rows[0].id }, { async complete() { throw Error("Must not call AI"); } }), { status: 404 });
});

test("10,000 stored questions produce a bounded page and bounded dedicated chat context", async t => {
  const { folder } = await setup(t);
  const now = new Date().toISOString();
  const questions = Array.from({ length: 10000 }, (_, n) => ({ question_id: randomUUID(), question: `PRIVATE ORIGINAL ${n}`, first_seen_at: now, updated_at: now, status: "open" }));
  const buddy_questions = questions.map((q, n) => ({ id: n.toString(16).padStart(24, "0"), question: `Generated question ${n}?`, source_ids: [q.question_id], created_at: now }));
  await writeFile(join(folder, "TEST-missing-info.json"), JSON.stringify({ version: 1, identity_id: "TEST", questions, groups: [], buddy_questions }));
  await assert.rejects(organiseMissingInfo(folder, "TEST", { async complete() { throw Error("Large queues must never reach the model"); } }), { status: 413 });
  const page = await listMissingInfoQuestions(folder, "TEST", new URLSearchParams("offset=50&limit=50"));
  assert.equal(page.total, 10000); assert.equal(page.rows.length, 50);
  assert(JSON.stringify(page).length < 20000); assert(!JSON.stringify(page).includes("PRIVATE ORIGINAL"));
  const context = await buddyMissingInfoContext(folder, "TEST");
  assert.equal(context.groups.length, 10); assert(JSON.stringify(context).length < 10000);
  assert(!JSON.stringify(context).includes("PRIVATE ORIGINAL"));
  let calls = 0;
  const reply = await new BuddyService().chat(folder, "TEST", { request_id: randomUUID(), message: "Hi" }, { async complete(_prompt, input) {
    calls++; const info = (input as { missing_info: { groups: unknown[]; may_ask: boolean } }).missing_info;
    assert.equal(info.groups.length, 10); assert.equal(info.may_ask, false);
    return { reply: "Hello", suggestions: [] };
  } });
  assert.equal(reply.reply, "Hello"); assert.equal(calls, 1);
});


test("ingestion invokes Buddy once, preserves originals and merges identical generated questions within the owner", async t => {
  const { folder, other, q1, q2 } = await setup(t);
  let calls = 0;
  const provider = { async complete(_prompt: string, input: unknown) {
    calls++; assert.deepEqual(Object.keys(input as object).sort(), ["original_question", "owner_identity_id"]);
    assert.equal((input as { owner_identity_id: string }).owner_identity_id, "TEST");
    return { question: "Which animals do you enjoy spending time with?" };
  } };
  const input = { question_id: q1, question: "Original request about favourite animals" };
  assert.equal((await submitMissingInfo(folder, "TEST", input, provider)).status, "ready");
  assert.equal((await submitMissingInfo(folder, "TEST", input, provider)).status, "ready");
  assert.equal(calls, 1);
  await submitMissingInfo(folder, "TEST", { question_id: q2, question: "Another request about favourite animals" }, provider);
  const saved = (await readMissingInfo(folder, "TEST")).data;
  assert.equal(saved.questions[0].question, input.question); assert.equal(saved.questions[0].status, "open");
  assert.equal(saved.buddy_questions?.length, 1); assert.equal(saved.buddy_questions?.[0].source_ids.length, 2);
  const page = await listMissingInfoQuestions(folder, "TEST", new URLSearchParams());
  assert.equal(page.rows[0].priority, 2); assert.equal(page.preparation.pending, 0);
  assert.equal((await readMissingInfo(other, "OTHER")).data.questions.length, 0);
  await assert.rejects(submitMissingInfo(other, "TEST", input, provider), { status: 404 });
  assert.equal(calls, 2);
});

test("rewrite failures retain requests and retry/backfill prepares only one outstanding question", async t => {
  const { folder, q1, q2 } = await setup(t);
  const failed = await submitMissingInfo(folder, "TEST", { question_id: q1, question: "Original city request" }, { async complete() { throw Error("upstream private error"); } });
  assert.equal(failed.status, "failed");
  const page = await listMissingInfoQuestions(folder, "TEST", new URLSearchParams());
  assert.equal(page.total, 0); assert.deepEqual(page.preparation, { pending: 1, failed: 1, processing: 0 });
  assert(!JSON.stringify((await readMissingInfo(folder, "TEST")).data).includes("upstream private"));
  await recordMissingInfo(folder, "TEST", { question_id: q2, question: "Legacy request" });
  assert.equal((await prepareMissingInfo(folder, "TEST", { async complete() { return { question: "Which city do you live in?" }; } })).status, "ready");
  assert.equal((await listMissingInfoQuestions(folder, "TEST", new URLSearchParams())).preparation.pending, 1);
  const invalid = await prepareMissingInfo(folder, "TEST", { async complete() { return { question: "" }; } });
  assert.equal(invalid.status, "failed"); assert.equal((await readMissingInfo(folder, "TEST")).data.questions.length, 2);
});

test("persisted leases deduplicate concurrent rewrites and changed originals reject late model results", async t => {
  const { folder, q1 } = await setup(t);
  await recordMissingInfo(folder, "TEST", { question_id: q1, question: "Old original" });
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const begin = new Promise<void>(resolve => { started = resolve; });
  let calls = 0;
  const provider = { async complete() { calls++; started(); await gate; return { question: "Old generated wording?" }; } };
  const first = rewriteMissingQuestion(folder, "TEST", q1, provider);
  await begin;
  assert.equal((await rewriteMissingQuestion(folder, "TEST", q1, provider)).status, "processing");
  assert.equal(calls, 1);
  await recordMissingInfo(folder, "TEST", { question_id: q1, question: "Corrected original" });
  release(); assert.equal((await first).status, "failed");
  assert.equal((await listMissingInfoQuestions(folder, "TEST", new URLSearchParams())).total, 0);
  await prepareMissingInfo(folder, "TEST", { async complete(_prompt, input) {
    assert.equal((input as { original_question: string }).original_question, "Corrected original");
    return { question: "Corrected wording?" };
  } });
  const saved = (await readMissingInfo(folder, "TEST")).data;
  assert.equal(saved.questions[0].question, "Corrected original"); assert.equal(saved.buddy_questions?.[0].question, "Corrected wording?");
});

test("an interrupted rewrite can be reclaimed after its lease expires", async t => {
  const { folder, q1 } = await setup(t);
  await recordMissingInfo(folder, "TEST", { question_id: q1, question: "Unfinished request" });
  const saved = (await readMissingInfo(folder, "TEST")).data;
  saved.questions[0].rewrite_attempt = { id: randomUUID(), started_at: new Date(Date.now() - 160000).toISOString() };
  await writeFile(join(folder, "TEST-missing-info.json"), JSON.stringify(saved));
  await prepareMissingInfo(folder, "TEST", { async complete() { return { question: "What would you like to tell me?" }; } });
  assert.equal((await listMissingInfoQuestions(folder, "TEST", new URLSearchParams())).total, 1);
  assert.equal((await readMissingInfo(folder, "TEST")).data.questions[0].rewrite_attempt, undefined);
});


test("Expert questions reuse the owned Missing Info/Buddy queue, deduplicate and prioritize required gaps", async t => {
  const { folder, other } = await setup(t);
  const request = { definition_hash: "a".repeat(64), questions: [
    { question: "Do you want to buy a property?", condition: "Purchase intent", reason: "No purchase intent recorded.", priority: 2 },
    { question: "Are your parents interested in investing?", condition: "Parents investment", reason: "Not recorded.", priority: 1 },
  ] };
  assert.equal((await registerExpertQuestions(folder, "TEST", request)).created, 2);
  assert.equal((await registerExpertQuestions(folder, "TEST", request)).created, 0);
  assert.equal((await registerExpertQuestions(folder, "TEST", { ...request, definition_hash: "b".repeat(64), questions: [{ ...request.questions[0], question: "DO YOU WANT TO BUY A PROPERTY!" }] })).created, 0);
  const reloaded = await readMissingInfo(folder, "TEST"); assert.equal(reloaded.data.questions.length, 2); assert.equal(reloaded.data.buddy_questions?.length, 2);
  const rows = await listMissingInfoQuestions(folder, "TEST", new URLSearchParams());
  assert.equal(rows.rows[0].question, request.questions[0].question); assert.equal(rows.rows[0].priority, 2);
  const context = await buddyMissingInfoContext(folder, "TEST"); assert.equal(context.groups[0].summary_questions[0], request.questions[0].question);
  assert.equal(context.groups[0].eligible_question_ids[0], reloaded.data.questions[0].question_id);
  await assert.rejects(registerExpertQuestions(other, "TEST", request), { status: 404 });
  assert.equal((await readMissingInfo(other, "OTHER")).data.questions.length, 0);
});

test('Expert question → Buddy → approval → confirmed answer resolves without changing another identity', async t => {
  const { folder, other } = await setup(t);
  const otherBefore = await readProfile(other, 'OTHER');
  await registerExpertQuestions(folder, 'TEST', { definition_hash: 'f'.repeat(64), questions: [{ question: 'Do you enjoy swimming?', condition: 'Swimming interest', reason: 'Swimming preference is not recorded.', priority: 2 }] });
  const stored = (await readMissingInfo(folder, 'TEST')).data, questionId = stored.questions[0].question_id;
  const buddy = new BuddyService();
  const first = await buddy.chat(folder, 'TEST', { request_id: randomUUID(), purpose: 'missing_info', message: 'Let us discuss my unanswered questions.' }, { async complete(_system, input) {
    const context = input as { missing_info: { may_ask: boolean; groups: { summary_questions: string[] }[] } };
    assert.equal(context.missing_info.may_ask, true); assert.equal(context.missing_info.groups[0].summary_questions[0], 'Do you enjoy swimming?');
    return { reply: 'Do you enjoy swimming?', suggestions: [], missing_info_question_ids: [questionId] };
  } });
  const reply = await buddy.chat(folder, 'TEST', { request_id: randomUUID(), conversation_id: first.conversation_id, message: 'I enjoy swimming.' }, { async complete() {
    return { reply: 'Review your preference before saving it.', suggestions: [{ category: 'like', keyword: 'Swimming', definition: 'I enjoy swimming.', evidence: 'I enjoy swimming.', reason: 'Your stated interest.', affinity: .8, context: '' }] };
  } });
  const before = await readProfile(folder, 'TEST'); assert.equal(before.profile.properties.preferences.length, 0);
  const proposal = reply.proposals[0]; assert(proposal);
  await buddy.approve(folder, 'TEST', { proposal_id: proposal.proposal_id, revision: proposal.revision, confirmed: true, category: proposal.category, preference: proposal.preference });
  const latest = await readProfile(folder, 'TEST'); assert.notEqual(latest.profile_revision, before.profile_revision);
  assert.equal(latest.profile.properties.preferences[0].definition, 'I enjoy swimming.');
  await organiseMissingInfo(folder, 'TEST', { async complete(_system, input) {
    const facts = (input as { confirmed_facts: Record<string, string> }).confirmed_facts;
    const source = Object.keys(facts).find(key => key.startsWith('preference.'))!; assert(facts[source].includes('I enjoy swimming.'));
    return { groups: [{ title: 'Swimming', question_ids: [questionId], summary_questions: [] }], resolutions: [{ question_id: questionId, evidence: [{ source, quote: 'I enjoy swimming.' }] }] };
  } });
  assert.equal((await listMissingInfoQuestions(folder, 'TEST', new URLSearchParams())).total, 0);
  assert.equal((await readMissingInfo(folder, 'TEST')).data.questions[0].status, 'resolved');
  assert.deepEqual(await readProfile(other, 'OTHER'), otherBefore);
});
