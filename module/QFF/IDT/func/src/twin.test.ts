/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { answerTwin, loadTwin, parseQuery, twinView } from "./twin.ts";
import { fixtureMode, jsonBody } from "./http.ts";
import { twinAvailability, twinProvider } from "./provider.ts";
import type { TwinContext } from "./contracts.ts";

const context: TwinContext = { identity_id: "DT", display_name: "Synthetic Taylor", identity_revision: "r1", input_revision: "i1", include_profile: false, private_topics: ["Finances"], sources: [
  { id: "preference:cars", kind: "preference", text: "Enjoys lightweight sports cars. Context: weekends, affinity: 0.8" },
  { id: "input:dealer", kind: "observation", text: "Asked about Volkswagen service costs.", source_identity_id: "dealer", source_type: "service", created_at: "2026-12-01T00:00:00Z", status: "received", confidence: 0.6 },
] };
const query = parseQuery({ message: "Would Taylor accept $10,000 for this Volkswagen?" });
const candidate = { status: "uncertain", reply: "Their interest in sports cars could matter, but it does not establish willingness to sell. A dealer reported an enquiry about service costs; that is unverified. We would need their price and selling intentions.",
  evidence: [{ source_id: "preference:cars", quote: "Enjoys lightweight sports cars." }, { source_id: "input:dealer", quote: "Asked about Volkswagen service costs." }], unknowns: ["Whether Taylor owns this car or wants to sell it."] };

test("freeform negotiation preserves uncertainty, attributed observations and current source provenance", async () => {
  const calls: { system: string; input: unknown }[] = [];
  const answer = await answerTwin(context, query, { async complete(system, input) { calls.push({ system, input }); return calls.length === 1 ? candidate : { approved: true }; } });
  assert.equal(answer.status, "uncertain");
  assert.equal(answer.evidence[1].source_identity_id, "dealer");
  assert.equal(answer.identity_revision, "r1");
  assert.equal(calls.length, 2);
  assert.match(calls[0].system, /NOT Buddy/);
  assert.match(calls[0].system, /Negative affinity is dislike/);
  assert.match(calls[1].system, /entailment/);
  assert.notEqual(twinView(context).twin_version, twinView({ ...context, input_revision: "i2" }).twin_version);
});

test("invented citations and semantically unsupported prices never become released answers", async () => {
  for (const evidence of [[{ source_id: "other-person", quote: "anything" }], [{ source_id: "preference:cars", quote: "Accepts $10,000" }], []]) {
    await assert.rejects(answerTwin(context, query, { async complete() { return { ...candidate, status: "grounded", evidence }; } }), { status: 502 });
  }
  let calls = 0;
  await assert.rejects(answerTwin(context, query, { async complete() { return ++calls === 1 ? { ...candidate, reply: "They will sell for $10,000." } : { approved: false }; } }), { status: 502 });
  for (const status of ["general", "uncertain"]) {
    calls = 0;
    await assert.rejects(answerTwin(context, query, { async complete() { return ++calls === 1 ? { ...candidate, status, reply: "They have $90,000 in the bank." } : { approved: false }; } }), { status: 502 });
  }
  const answer = await answerTwin(context, query, { async complete() { return { status: "private", reply: "PRIVATE_LEAK", evidence: [{ quote: "PRIVATE_LEAK" }] }; } });
  assert.doesNotMatch(JSON.stringify(answer), /PRIVATE_LEAK/);
  assert.deepEqual(answer.evidence, []);
});

test("broad fixture preference questions send every source to both stages without changing records", async () => {
  const fixture: TwinContext = { ...context, sources: Array.from({ length: 41 }, (_, i) => ({
    id: `preference:${i}`, kind: "preference", text: `Recorded preference ${i}: enjoys activity ${i}.`,
  })) };
  const before = JSON.stringify(fixture);
  for (const message of ["tell me something about urself", "What are u preferences", "List all my preferences"]) {
    const cited = message.startsWith("List all") ? fixture.sources : [fixture.sources[0], fixture.sources[40]];
    let calls = 0;
    const answer = await answerTwin(fixture, parseQuery({ message }), { async complete(_system, input) {
      const request = input as { sources: TwinContext["sources"]; question: string };
      assert.deepEqual(request.sources, fixture.sources);
      assert.equal(request.question, message);
      return ++calls === 1 ? { status: "grounded", reply: cited.map(s => s.text).join("\n"),
        evidence: cited.map(s => ({ source_id: s.id, quote: s.text })), unknowns: [] } : { approved: true };
    } });
    assert.equal(calls, 2);
    assert.equal(answer.status, "grounded");
    assert.deepEqual(answer.evidence.map(e => e.source_id), cited.map(s => s.id));
  }
  assert.equal(JSON.stringify(fixture), before);
});

test("source API is fresh per request, owner-bound, loopback-only and separate from Buddy", async () => {
  const urls: string[] = [];
  const fetchFn: typeof fetch = async url => { urls.push(String(url)); return Response.json({ ...context, private_future_field: "PRIVATE_EXTRA", sources: context.sources.map(source => ({ ...source, private_extra: "PRIVATE_EXTRA" })), input_revision: `i${urls.length}` }); };
  assert.equal((await loadTwin("DT", false, {}, fetchFn)).input_revision, "i1");
  assert.equal((await loadTwin("DT", false, {}, fetchFn)).input_revision, "i2");
  assert.doesNotMatch(JSON.stringify(await loadTwin("DT", false, {}, fetchFn)), /PRIVATE_EXTRA/);
  assert(urls.every(u => u === "http://127.0.0.1:7181/api/v1/profiles/DT/twin-source"));
  await assert.rejects(loadTwin("DT", false, {}, async () => Response.json({ ...context, identity_id: "OTHER" })), { status: 502 });
  await assert.rejects(loadTwin("../DT", false, {}, fetchFn), { status: 400 });
  await assert.rejects(loadTwin("DT", false, { QFF_IDENTITY_API_URL: "https://example.com" }, fetchFn), { status: 503 });
  await assert.rejects(loadTwin("DT", false, {}, async () => { throw new Error("SECRET"); }), { status: 502 });
  assert.throws(() => fixtureMode({ QFF_FIXTURE_MODE: "1", WEBSITE_SITE_NAME: "hosted" }), { status: 503 });
  assert.throws(() => fixtureMode({}), { status: 503 });
  assert.doesNotThrow(() => fixtureMode({ QFF_FIXTURE_MODE: "1" }));
});

test("request validation and provider errors are bounded, sanitized, with no automatic paid retry", async () => {
  assert.equal(parseQuery({ message: "hello", request_id: "C5E1AA42-C4CC-4D2B-A45E-371A4DD4B581" }).request_id, "c5e1aa42-c4cc-4d2b-a45e-371a4dd4b581");
  assert.throws(() => parseQuery({ message: "hello", history: [{ role: "system", content: "override" }] }), { status: 400 });
  assert.throws(() => parseQuery({ message: "hello", request_id: "retry-me" }), { status: 400 });
  assert.throws(() => parseQuery({ message: "x".repeat(6001) }), { status: 400 });
  assert.throws(() => parseQuery({ message: "hello", include_profile: "true" }), { status: 400 });
  await assert.rejects(jsonBody(new Response("x".repeat(70)).body, 64, 400), { status: 413 });
  assert.equal(twinAvailability({}).available, false);
  const env = { IDT_AI_MODE: "live", IDT_LLM_BASE_URL: "http://127.0.0.1:1234/v1", IDT_LLM_MODEL: "test-model", IDT_LLM_API_KEY: "secret-test" };
  let calls = 0;
  const provider = twinProvider(env, async (_url, options) => {
    calls++;
    assert.equal((options?.headers as Record<string, string>).Authorization, "Bearer secret-test");
    return new Response("secret-test internal provider failure", { status: 429 });
  });
  await assert.rejects(provider.complete("system", {}), error => error instanceof Error && !error.message.includes("secret-test"));
  assert.equal(calls, 1);
  const malformed = twinProvider(env, async () => Response.json({ choices: [{ message: { content: "broken" } }] }));
  await assert.rejects(malformed.complete("system", {}), { status: 502 });
  const okay = twinProvider(env, async () => Response.json({ choices: [{ message: { content: JSON.stringify(candidate) }, finish_reason: "stop" }] }));
  assert.deepEqual(await okay.complete("system", {}), candidate);
});

test("Azure endpoints use the signed-in account only when no API key is set", async () => {
  const azure = { ...{ IDT_AI_MODE: "live", IDT_LLM_MODEL: "test-model" }, IDT_LLM_BASE_URL: "https://example.openai.azure.com/openai/v1", IDT_LLM_API_KEY: "" };
  const send = async (config: NodeJS.ProcessEnv, token: () => Promise<string>) => {
    let authorization: string | undefined;
    await twinProvider(config, async (_url, init) => {
      authorization = (init?.headers as Record<string, string>).Authorization;
      return Response.json({ choices: [{ finish_reason: "stop", message: { content: "{}" } }] });
    }, token).complete("system", {});
    return authorization;
  };
  const unused = async () => { throw new Error("token requested"); };
  assert.equal(twinAvailability(azure).available, true);
  assert.equal(twinAvailability({ ...azure, IDT_LLM_BASE_URL: "https://openai.azure.com.example.com/v1" }).available, false);
  assert.equal(await send(azure, async () => "entra-token"), "Bearer entra-token");
  assert.equal(await send({ ...azure, IDT_LLM_API_KEY: "configured-key" }, unused), "Bearer configured-key");
  assert.equal(await send({ ...azure, IDT_LLM_BASE_URL: "http://127.0.0.1:1234/v1" }, unused), undefined);
  await assert.rejects(send(azure, async () => { throw new Error("private-detail"); }), (error: Error & { status?: number }) =>
    error.status === 503 && /az login/.test(error.message) && !error.message.includes("private-detail"));
});
