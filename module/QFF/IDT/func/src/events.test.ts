import assert from "node:assert/strict";
import { test } from "node:test";
import { withHistory } from "./events.ts";

const answer = {
  status: "uncertain", reply: "I cannot confirm that.", evidence: [],
  unknowns: ["Whether Taylor owns this car or wants to sell it."],
};

test("reviewed Twin gaps retain a declarative unknown while sending a safe Buddy question", async () => {
  let body: Record<string, unknown> | undefined;
  const result = await withHistory("DT", "preview", "Would Taylor sell this car?", async notes => {
    notes({ approved: true, gaps: [{ question: "Do you own this car or want to sell it?",
      missing_information: "Whether Taylor owns this car or wants to sell it.", reason: "Needed to assess the scenario." }] });
    return answer;
  }, { eventId: "c5e1aa42-c4cc-4d2b-a45e-371a4dd4b581", fetchFn: async (_url, init) => {
    body = JSON.parse(String(init?.body));
    return new Response(null, { status: 201 });
  } });
  assert.equal(result.persistence, undefined);
  assert.deepEqual(body?.questions, ["Do you own this car or want to sell it?"]);
  assert.deepEqual(body?.gaps, [{ question: "Do you own this car or want to sell it?",
    missing_information: "Whether Taylor owns this car or wants to sell it.", reason: "Needed to assess the scenario." }]);
  assert.equal(body?.event_id, "c5e1aa42-c4cc-4d2b-a45e-371a4dd4b581");
});

test("arbitrary reviewer strings do not become Twin Missing Info gaps", async () => {
  let body: Record<string, unknown> | undefined;
  await withHistory("DT", "preview", "Would Taylor sell this car?", async notes => {
    notes({ approved: true, question: "What is Taylor's bank balance?", gaps: [{ question: "What is Taylor's bank balance?",
      missing_information: "Taylor's bank balance is unknown.", reason: "Unrelated." }] });
    return answer;
  }, { fetchFn: async (_url, init) => {
    body = JSON.parse(String(init?.body));
    return new Response(null, { status: 201 });
  } });
  assert.deepEqual(body?.questions, []);
  assert.deepEqual(body?.gaps, []);
});

test("a learning write failure is returned with the otherwise safe Twin answer", async () => {
  const result = await withHistory("DT", "preview", "Would Taylor sell this car?", async () => answer,
    { fetchFn: async () => new Response(null, { status: 503 }) });
  assert.equal(result.reply, answer.reply);
  assert.equal(result.persistence?.status, "failed");
  assert.match(result.persistence?.message ?? "", /Missing Info follow-up/);
});
