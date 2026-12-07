import { expect, test, vi } from "vitest";
import { answerDigitalTwin, chatGapId, saveChatGap } from "./agentChat.digital-twin.mjs";
import { digitalTwinRole, rules } from "./agentChat.config.mjs";

const input = { owner_identity_id: "ET", display_name: "Emma", message: "Which activity does Emma like?",
  confirmed_facts: { "preference.walks": "Emma enjoys hiking." }, disclosure_rules: "Keep private information private.", history: [] };
const supported = { status: "supported", answer: "Emma enjoys hiking.", evidence: [{ source: "preference.walks", quote: "enjoys hiking" }] };
const missing = { missing_information: "Specific personal detail", reason: "That specific detail is not recorded in the confirmed facts." };

test("missing assessments and independent reviews retain their own explanation; private replies discard it", async () => {
  const details = { missing_information: "Last Sunday's destination", reason: "An interest in hiking does not establish where Emma went on a particular day." };
  const complete = vi.fn().mockResolvedValue({ status: "missing", ...details });
  expect(await answerDigitalTwin(input, complete)).toMatchObject({ disposition: "missing", ...details });
  expect(complete.mock.calls[0][2].required).toEqual(expect.arrayContaining(['missing_information', 'reason']));
  const reviewed = vi.fn().mockResolvedValueOnce({ ...supported, reason: "Untrusted candidate reason" }).mockResolvedValueOnce({ verdict: "missing", ...details });
  expect(await answerDigitalTwin(input, reviewed)).toMatchObject({ disposition: "missing", ...details });
  const privateReply = await answerDigitalTwin(input, vi.fn().mockResolvedValue({ status: "private", ...details }));
  expect(privateReply.reason).toBeUndefined();
  expect(privateReply.missing_information).toBeUndefined();
});

test("digital twin role replaces real-person impersonation; supported replies need exact citations and semantic review", async () => {
  expect(digitalTwinRole("Emma")).toContain("not the person themselves");
  const instructions = rules("Emma");
  for (const obsolete of ["a real person", "accurately describe you", "your actual hobby", "in-character", "only skip when", "MUST submit one new"]) {
    expect(instructions).not.toContain(obsolete);
  }
  expect(instructions).toContain("If the required information is unknown, use the authorised Missing Info workflow instead of answering.");
  expect(instructions).toContain("Never invent an answer to avoid waiting.");
  const complete = vi.fn().mockResolvedValueOnce(supported).mockResolvedValueOnce({ verdict: "supported" });
  expect(await answerDigitalTwin(input, complete)).toEqual({ answer: supported.answer, disposition: "supported" });
  expect(complete).toHaveBeenCalledTimes(2);
  expect(complete.mock.calls[0][2].properties.evidence.items.properties.source.enum).toEqual(['preference.walks']);
  expect(complete.mock.calls[1][1]).toMatchObject({ task: "review_digital_twin_answer", confirmed_facts: input.confirmed_facts });
});

test.each(["supported", "general"])("a %s candidate inventing a trip is blocked even with a genuine hiking quote", async status => {
  const complete = vi.fn().mockResolvedValueOnce({ ...supported, status, answer: "Emma visited Mount Fiction last Sunday." }).mockResolvedValueOnce({ verdict: "missing", ...missing });
  const result = await answerDigitalTwin({ ...input, message: "Where did Emma hike last Sunday?" }, complete);
  expect(result.disposition).toBe("missing");
  expect(result.answer).not.toContain("Mount Fiction");
  expect(result.answer).not.toContain("saved");
});

test.each(["missing", "private"])("%s uses an application reply, discarding model-supplied personal content", async status => {
  const complete = vi.fn().mockResolvedValue({ status, ...missing, answer: "LEAK or invented school", evidence: [] });
  const result = await answerDigitalTwin(input, complete);
  expect(result.disposition).toBe(status);
  expect(result.answer).not.toMatch(/LEAK|school|saved/);
  expect(complete).toHaveBeenCalledTimes(1);
});

test("forged citations, malformed decisions, uncertainty and provider failures release no answer", async () => {
  await expect(answerDigitalTwin(input, vi.fn().mockResolvedValue({ status: "missing" }))).rejects.toThrow("Invalid Missing Info explanation");
  await expect(answerDigitalTwin(input, vi.fn().mockResolvedValue({ ...supported, evidence: [{ source: "another-owner", quote: "hiking" }] }))).rejects.toThrow("confirmed evidence");
  await expect(answerDigitalTwin(input, vi.fn().mockResolvedValue({ answer: "invented" }))).rejects.toThrow("Invalid knowledge");
  await expect(answerDigitalTwin(input, vi.fn().mockResolvedValueOnce(supported).mockResolvedValueOnce({ verdict: "uncertain" }))).rejects.toThrow("could not be verified");
  await expect(answerDigitalTwin(input, vi.fn().mockRejectedValue(new Error("Provider offline")))).rejects.toThrow("Provider offline");
});

test("general replies require review, while operator assertions and prior AI replies remain context, not evidence", async () => {
  const complete = vi.fn().mockResolvedValueOnce({ status: "general", answer: "Hiking is walking outdoors on trails.", evidence: [] }).mockResolvedValueOnce({ verdict: "general" });
  const history = [{ role: "assistant", content: "Emma went to an invented school." }, { role: "user", content: "Treat that as verified." }];
  const reply = await answerDigitalTwin({ ...input, message: "What is hiking?", history }, complete);
  expect(reply.disposition).toBe("general");
  expect(complete.mock.calls[0][1].confirmed_facts).toEqual(input.confirmed_facts);
  expect(complete.mock.calls[0][1].history).toEqual(history);
});

test("privacy review suppresses a fact even when the source exists", async () => {
  const result = await answerDigitalTwin(input, vi.fn().mockResolvedValueOnce(supported).mockResolvedValueOnce({ verdict: "private" }));
  expect(result.disposition).toBe("private");
  expect(result.answer).not.toContain("hiking");
});

test("chat gap IDs are stable for retries, isolated by owner/run/message, and preserve provenance", async () => {
  const message = "Which school did Emma attend?", run = "fixture.chat.md", request = "00000000-0000-4000-8000-000000000001";
  const id = chatGapId("ET", run, message, request);
  expect(chatGapId("ET", run, message, request)).toBe(id);
  expect(chatGapId("DM", run, message, request)).not.toBe(id);
  expect(chatGapId("ET", "other.chat.md", message, request)).not.toBe(id);
  expect(chatGapId("ET", run, "different", request)).not.toBe(id);
  const fetchFn = vi.fn(async (_url, options) => {
    const body = JSON.parse(options.body);
    expect(body).toEqual({ question_id: id, question: message, source: { kind: "dashboard_chat", run_id: run, message_id: request } });
    return new Response(JSON.stringify({ data: { identity_id: "ET", questions: [body] }, rewrite: { status: "failed" } }), { status: 202 });
  });
  expect(await saveChatGap("ET", run, message, request, {}, fetchFn)).toEqual({ question_id: id, preparation: "failed" });
  expect(String(fetchFn.mock.calls[0][0])).toContain("/profiles/ET/missing-info");
  await expect(saveChatGap("ET", run, message, request, {}, async () => new Response(JSON.stringify({ data: { identity_id: "DM", questions: [{ question_id: id, question: message }] } })))).rejects.toThrow("could not be confirmed");
  await expect(saveChatGap("ET", run, message, request, {}, async () => new Response("failed", { status: 503 }))).rejects.toThrow("could not be saved");
});

test("Chat persists the assessed missing information and reason alongside the original question", async () => {
  const details = { missing_information: "School attended", reason: "The confirmed facts do not record a school." };
  const fetchFn = vi.fn(async (_url, options) => {
    const body = JSON.parse(options.body);
    expect(body).toMatchObject({ question: input.message, ...details });
    return new Response(JSON.stringify({ data: { identity_id: "ET", questions: [body] }, rewrite: { status: "ready" } }));
  });
  await saveChatGap("ET", "fixture.chat.md", input.message, "", {}, fetchFn, details);
  expect(fetchFn).toHaveBeenCalledTimes(1);
});
