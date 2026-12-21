import { randomUUID } from "node:crypto";
import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { updateBuddyMemory } from "./buddy-memory.ts";
import { appendTwinQuestions } from "./missing-info.ts";
import { matchingPreference, readProfile, verifyIdentityOwner, RequestError, validatePreference } from "./repository.ts";
import type { Preference } from "./contracts.ts";

function invalid(): never { throw new RequestError(400, "Invalid twin event."); }
function text(value: unknown, limit: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > limit) invalid();
  return value.trim();
}
const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
type Gap = { question: string; missing_information?: string; reason?: string };
function gaps(value: unknown): Gap[] {
  if (!Array.isArray(value) || value.length > 12) invalid();
  const seen = new Set<string>();
  return value.map(raw => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) invalid();
    const gap = raw as Record<string, unknown>;
    if (Object.keys(gap).some(key => !["question", "missing_information", "reason"].includes(key))) invalid();
    const question = text(gap.question, 500);
    if (!/[?？]$/.test(question)) invalid();
    const missingInformation = gap.missing_information, reason = gap.reason;
    const hasDetails = missingInformation !== undefined || reason !== undefined;
    if (hasDetails && (typeof missingInformation !== "string" || !missingInformation.trim() || missingInformation.length > 500
      || typeof reason !== "string" || !reason.trim() || reason.length > 1000)) invalid();
    const key = question.normalize("NFKC").trim().toLowerCase();
    if (seen.has(key)) invalid();
    seen.add(key);
    if (!hasDetails) return { question };
    if (typeof missingInformation !== "string" || typeof reason !== "string") invalid();
    return { question, missing_information: missingInformation.trim(), reason: reason.trim() };
  });
}

// The caller cannot select a file, supply record state or update an existing proposal.
export async function appendTwinEvent(folder: string, id: string, body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) invalid();
  const event = body as Record<string, unknown>;
  if (Object.keys(event).some(k => !["scope","question","reply","status","questions","gaps","event_id","recommendation"].includes(k))) invalid();
  const { scope, recommendation } = event;
  if (scope !== "preview" && scope !== "research") invalid();
  const status = text(event.status, 30);
  if (!(scope === "preview" ? ["grounded","uncertain","general","private","failed"] : ["match","no_match","insufficient_info","failed"]).includes(status)) invalid();
  if (event.questions !== undefined && (!Array.isArray(event.questions) || event.questions.length > 12 || event.questions.some(q => !/[?？]$/.test(text(q, 500))))) invalid();
  if (event.questions === undefined && event.gaps === undefined) invalid();
  const eventGaps = event.gaps === undefined
    ? [...new Set((event.questions as unknown[]).map(question => text(question, 500)))].map(question => ({ question }))
    : gaps(event.gaps);
  if (event.questions !== undefined && event.gaps !== undefined && (event.questions.length !== eventGaps.length
    || event.questions.some((question, index) => text(question, 500) !== eventGaps[index].question))) invalid();
  if (["private","failed"].includes(status) && (eventGaps.length || recommendation)) invalid();
  if (event.event_id !== undefined && (typeof event.event_id !== "string" || !guid.test(event.event_id))) invalid();
  await verifyIdentityOwner(folder, id);
  const request_id = typeof event.event_id === "string" ? event.event_id.toLowerCase() : randomUUID(), created_at = new Date().toISOString();
  const audit = { request_id, created_at, scope, status, question: text(event.question, 6000), reply: text(event.reply, 20000), ...(event.event_id ? { event_id: request_id } : {}) };
  let suggest: (() => Promise<unknown>) | undefined;
  if (recommendation !== undefined) {
    if (!recommendation || typeof recommendation !== "object") invalid();
    const r = recommendation as Record<string, unknown>;
    if (Object.keys(r).some(k => !["source_id","definition","reason"].includes(k))) invalid();
    const snapshot = await readProfile(folder, id);
    const source = (snapshot.profile.properties.preferences as unknown as Preference[]).find(p =>
      matchingPreference(p) && "preference:" + p.preference_id === r.source_id);
    if (!source) invalid();
    const definition = text(r.definition, 4000), reason = text(r.reason, 500);
    if (/[?？]/.test(definition)) invalid();
    const { keyword, kind, want_type, personas } = source;
    const preference = { keyword, definition, kind, personas, ...(want_type ? { want_type } : {}) };
    validatePreference(preference);
    if (definition !== source.definition) suggest = () => updateBuddyMemory(folder, id, memory => {
      if (memory.proposals.some(p => !p.target_contact_id && p.source?.preference_id === source.preference_id && p.preference?.definition === definition)) return;
      memory.proposals.push({ proposal_id: randomUUID(), conversation_id: "digital-twin", request_id, created_at,
        status: "pending", revision: snapshot.revision, source, preference, evidence: source.definition, reason,
        category: kind === "want" ? "goal" : personas.some(a => a.affinity < 0) ? "dislike" : "like", similar: [] });
    });
  }
  // Keep a valid interaction even if the optional learning queues cannot be written.
  await appendFile(join(folder, id + "-twin-history.jsonl"), JSON.stringify(audit) + "\n", { mode: 0o600 });
  if (eventGaps.length) await appendTwinQuestions(folder, id, eventGaps, event.event_id === undefined ? undefined : request_id);
  await suggest?.();
  return { request_id };
}
