import { expect, test, vi } from "vitest";
import { loadMissingInfo } from "./missing-info.mjs";

const owners = [{ identityId: "DM", displayName: "Same name" }, { identityId: "ET", displayName: "Same name" }];
const question = { question_id: "shared-question", question: "What do you enjoy?", status: "open", first_seen_at: "2026-12-06T07:00:00Z" };
const document = (id, questions = [question], buddy_questions = []) => new Response(JSON.stringify({ data: { identity_id: id, questions, buddy_questions } }));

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
});
