import { record, TwinError } from "./http.ts";

export function repositoryUrl(id: string, route: "twin-source" | "twin-events", env = process.env) {
  let base: URL;
  try { base = new URL(env.QFF_IDENTITY_API_URL || "http://127.0.0.1:7181"); }
  catch { throw new TwinError(503, "Configure the Identity Repository URL in IDT."); }
  if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname) || !["http:", "https:"].includes(base.protocol)
    || base.username || base.password || base.search || base.hash) throw new TwinError(503, "The fixture Identity Repository URL must use loopback.");
  return new URL(`/api/v1/profiles/${encodeURIComponent(id)}/${route}`, base);
}

export const reviewNotes = `
For an approved response with a safe, concrete unanswered item in candidate.unknowns, optionally include "gaps":[{"question":"one short neutral question for Buddy?","missing_information":"the exact matching candidate.unknowns item","reason":"short reason it is needed"}]. A missing_information value may be declarative; copy it exactly rather than changing it into a question. Include a gap only when its missing_information exactly matches a candidate.unknowns entry and its question asks only for that missing information, without assuming facts or quoting a requester. Exclude private or identifying details. Never manufacture a gap from an arbitrary string. Omit gaps when inappropriate.
Only when an existing cited preference needs a wording correction, optionally include "recommendation":{"source_id":"preference:...","definition":"clearer statement preserving every exception","reason":"short reason"}. Never confirm or infer a new fact. These fields are private review notes.`;

type Answer = { status: string; reply: string; unknowns: string[]; evidence: { source_id: string }[] };
type Gap = { question: string; missing_information: string; reason: string };
type HistoryOptions = { eventId?: string; fetchFn?: typeof fetch };
const question = (value: unknown) => typeof value === "string" && !!value.trim() && value.trim().length <= 500 && /[?？]$/.test(value.trim());
const value = (input: unknown, limit: number) => typeof input === "string" && !!input.trim() && input.trim().length <= limit;
const sameUnknown = (input: string) => input.normalize("NFKC").trim().replace(/\s+/g, " ");

// Only the independent reviewer can turn an answer's unknown into a learning gap.
// This retains declarative unknowns as provenance without treating arbitrary text as a fact or request.
function reviewedGaps(answer: Answer | undefined, notes: Record<string, unknown>): Gap[] {
  if (!answer || answer.status === "private" || !Array.isArray(notes.gaps) || notes.gaps.length > 12) return [];
  const unknowns = new Set(answer.unknowns.map(sameUnknown)), seen = new Set<string>();
  const gaps: Gap[] = [];
  for (const raw of notes.gaps) {
    if (!record(raw) || Object.keys(raw).some(key => !["question", "missing_information", "reason"].includes(key))
      || typeof raw.question !== "string" || typeof raw.missing_information !== "string" || typeof raw.reason !== "string"
      || !question(raw.question) || !value(raw.missing_information, 500) || !value(raw.reason, 500)) continue;
    const missing_information = raw.missing_information.trim(), key = sameUnknown(missing_information), text = raw.question.trim();
    if (!unknowns.has(key) || seen.has(key) || gaps.some(gap => sameUnknown(gap.question) === sameUnknown(text))) continue;
    seen.add(key);
    gaps.push({ question: text, missing_information, reason: raw.reason.trim() });
  }
  return gaps;
}

async function persistInteraction(id: string, scope: "preview" | "research", questionText: string, answer: Answer | undefined,
  notes: Record<string, unknown>, options: HistoryOptions) {
  const gaps = reviewedGaps(answer, notes);
  const r = notes.recommendation;
  const recommendation = record(r) && answer?.status !== "private"
    && typeof r.definition === "string" && r.definition.trim() && r.definition.length <= 4000 && !/[?？]/.test(r.definition)
    && typeof r.reason === "string" && r.reason.trim() && r.reason.length <= 500
    && answer?.evidence.some(e => e.source_id === r.source_id && e.source_id.startsWith("preference:"))
    ? { source_id: r.source_id, definition: r.definition, reason: r.reason } : undefined;
  try {
    const response = await (options.fetchFn ?? fetch)(repositoryUrl(id, "twin-events"), {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope, question: questionText, reply: answer?.reply ?? "No answer released.", status: answer?.status ?? "failed",
        questions: gaps.map(gap => gap.question), gaps, ...(options.eventId ? { event_id: options.eventId } : {}), recommendation })
    });
    await response.body?.cancel();
    if (!response.ok) throw Error(String(response.status));
    return undefined;
  } catch (error) {
    console.warn("[IDT] Could not record interaction", { scope, reason: error instanceof Error ? error.message : "storage" });
    return { status: "failed" as const, message: "This reply is available, but its Missing Info follow-up could not be saved. Please retry the same message." };
  }
}

export async function withHistory<T extends Answer>(id: string, scope: "preview" | "research", question: string,
  run: (notes: (review: Record<string, unknown>) => void) => Promise<T>, options: HistoryOptions = {}): Promise<T & { persistence?: { status: "failed"; message: string } }> {
  let notes: Record<string, unknown> = {};
  let answer: T | undefined;
  try {
    answer = await run(review => { notes = review; });
  } catch (error) {
    await persistInteraction(id, scope, question, answer, notes, options);
    throw error;
  }
  const persistence = await persistInteraction(id, scope, question, answer, notes, options);
  return persistence ? { ...answer, persistence } : answer;
}
