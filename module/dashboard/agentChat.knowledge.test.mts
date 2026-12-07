import { expect, test } from "vitest";
import { identityFacts, knowledgeAction, validAnswerEvidence } from "./agentChat.knowledge.mjs";
const question = { id: "question-1", text: "Which sport do you like?" };
const facts = { "preference.p1": "I like swimming." };
test("known answers need exact confirmed evidence; missing and private never invent answers", () => {
  const known = knowledgeAction({ status: "supported", answer: "Swimming", evidence: [{ source: "preference.p1", quote: "swimming" }] }, question, facts);
  expect((known.action.body as { option: string }).option).toBe("Swimming");
  expect(knowledgeAction({ status: "missing" }, question, facts).action).toEqual({ method: "POST", path: "/missing-info", body: { question_id: question.id } });
  expect(knowledgeAction({ status: "private" }, question, facts).action.method).toBe("NONE");
  expect(() => knowledgeAction({ status: "error" }, question, facts)).toThrow();
  expect(() => knowledgeAction({ status: "supported", answer: "Tennis", evidence: [{ source: "preference.p1", quote: "tennis" }] }, question, facts)).toThrow();
  expect(validAnswerEvidence([{ source: "other-person", quote: "swimming" }], facts)).toBe(false);
});
test("confirmed evidence excludes drafts, contacts, superseded preferences and receipts", () => {
  const saved = identityFacts({ snapshot: { profile: { identity: { identity_id: "TEST", name: "Test", buddy_contact_updates: { secret: "x" } },
    properties: { preferences: [{ preference_id: "old", superseded_by: "new", definition: "Old" }, { preference_id: "new", definition: "Swimming", buddy_approval: { secret: "x" } }] } } } } as any);
  expect(Object.keys(saved)).toEqual(["identity.name", "preference.new"]);
  expect(JSON.stringify(saved)).not.toMatch(/secret|Old/);
});

test("missing actions carry bounded explanations but private actions never include them", () => {
  const details = { missing_information: "Preferred sport", reason: "Swimming is an interest, but a favourite sport is not recorded." };
  expect(knowledgeAction({ status: "missing", ...details }, question, facts).action.body).toEqual({ question_id: question.id, ...details });
  expect(knowledgeAction({ status: "private", ...details }, question, facts).action).toEqual({ method: "NONE" });
  expect(() => knowledgeAction({ status: "missing", ...details, reason: "" }, question, facts)).toThrow("Invalid Missing Info explanation");
});
