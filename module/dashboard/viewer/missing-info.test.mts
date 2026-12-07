import { expect, test, vi } from "vitest";
import { loadMissingInfo } from "./missing-info.mjs";
import { missingInfoText } from "./viewer-missing-info.mjs";

const owners = [{ identityId: "DM", displayName: "Same name" }, { identityId: "ET", displayName: "Same name" }];
const question = { question_id: "shared-question", question: "What do you enjoy?", status: "open", first_seen_at: "2026-12-06T07:00:00Z" };
const document = (id, questions = [question], buddy_questions = []) => new Response(JSON.stringify({ data: { identity_id: id, questions, buddy_questions } }));

test("combines first-person descriptions and reasons without changing saved wording", () => {
  const row = { question: 'Which school did Emma attend?', missingInformation: "I don't know which school Emma attended.", reason: "I don't have that information recorded in her profile." };
  expect(missingInfoText(row)).toBe(`${row.missingInformation} ${row.reason}`);
  expect(missingInfoText({ ...row, missingInformation: 'School attended', reason: 'No school is recorded' })).toBe('I need to clarify “School attended”. My recorded reason: No school is recorded.');
  expect(missingInfoText({ ...row, missingInformation: '', reason: 'Not recorded for this request.' })).toBe(`I need to clarify “${row.question}”. I don't have a recorded reason for this request.`);
});

test("reads only supplied owners, retaining separate rows and original wording for a shared question", async () => {
  const fetchFn = vi.fn(async url => String(url).includes("/DM/")
    ? document("DM", [question], [{ question: "What activity do you enjoy?", source_ids: [question.question_id] }])
    : document("ET", [{ ...question, first_seen_at: "2026-12-06T08:00:00Z", rewrite_failed: true }]));
  const result = await loadMissingInfo(owners, {}, fetchFn);
  expect(result.errors).toEqual([]);
  expect(result.rows.map(r => [r.identityId, r.preparation])).toEqual([["ET", "Needs retry"], ["DM", "Ready"]]);
  expect(result.rows[1]).toMatchObject({ question: question.question, buddyQuestion: "What activity do you enjoy?", displayName: "Same name" });
  expect(new Set(result.rows.map(r => r.id)).size).toBe(2);
  expect(fetchFn.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(["/api/v1/profiles/DM/missing-info", "/api/v1/profiles/ET/missing-info"]);
});

test.each(["wrong-owner", "unavailable", "malformed"])("reports %s per owner without exposing its rows or hiding successful owners", async failure => {
  const result = await loadMissingInfo(owners, {}, async url => {
    if (String(url).includes("/ET/")) return document("ET");
    if (failure === "unavailable") return new Response("private error detail", { status: 503 });
    if (failure === "malformed") return document("DM", [{ ...question, question: null }]);
    return document("SOMEONE_ELSE");
  });
  expect(result.rows.map(r => r.identityId)).toEqual(["ET"]);
  expect(result.errors).toEqual([{ ...owners[0], message: "Could not load saved Missing Info." }]);
});

test("empty owners do not fetch; pending and answered sources remain visible", async () => {
  const fetchFn = vi.fn();
  expect(await loadMissingInfo([], {}, fetchFn)).toEqual({ rows: [], errors: [] });
  expect(fetchFn).not.toHaveBeenCalled();
  const result = await loadMissingInfo([owners[0]], {}, async () => document("DM", [{ ...question, status: "resolved" }]));
  expect(result.rows[0]).toMatchObject({ status: "Answered", preparation: "Pending", buddyQuestion: "" });
  expect(result.rows[0]).toMatchObject({ missingInformation: question.question, reason: "Not recorded for this request." });
});

test("returns saved explanations and only card ownership fields, never the owner's full snapshot", async () => {
  const source = { ...question, missing_information: "Preferred outdoor activity", reason: "No specific outdoor preference is recorded." };
  const owner = { ...owners[0], snapshot: { private: "Must stay on the server" } };
  const result = await loadMissingInfo([owner], {}, async () => document("DM", [source]));
  expect(result.rows[0]).toMatchObject({ missingInformation: source.missing_information, reason: source.reason });
  expect(result.rows[0]).not.toHaveProperty('snapshot');
  const failure = await loadMissingInfo([owner], {}, async () => document("DM", [{ ...source, reason: null }]));
  expect(failure.rows).toEqual([]);
  expect(failure.errors).toEqual([{ ...owners[0], message: "Could not load saved Missing Info." }]);
});
