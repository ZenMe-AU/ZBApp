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
For an approved response with a safe unanswered preference, include "question" with one short neutral question for Buddy. Ask directly about the missing preference without assuming facts or quoting a requester. Exclude private or identifying details. Omit when inappropriate.
Only when an existing cited preference needs a wording correction, optionally include "recommendation":{"source_id":"preference:...","definition":"clearer statement preserving every exception","reason":"short reason"}. Never confirm or infer a new fact. These fields are private review notes.`;

type Answer = { status: string; reply: string; unknowns: string[]; evidence: { source_id: string }[] };
export async function withHistory<T extends Answer>(id: string, scope: "preview" | "research", question: string,
  run: (notes: (review: Record<string, unknown>) => void) => Promise<T>) {
  let notes: Record<string, unknown> = {};
  let answer: T | undefined;
  try {
    answer = await run(review => { notes = review; });
    return answer;
  } finally {
    const questions: string[] = [];
    if (answer?.unknowns.length && answer.status !== "private") {
      const candidates = typeof notes.question === "string" && notes.question.trim().length <= 500 && /[?？]$/.test(notes.question.trim())
        ? [notes.question] : answer.unknowns.slice(0, 12);
      for (const gap of candidates) {
        if (gap.trim().length <= 500 && /[?？]$/.test(gap.trim())) questions.push(gap.trim());
      }
    }
    const r = notes.recommendation;
    const recommendation = record(r) && answer?.status !== "private"
      && typeof r.definition === "string" && r.definition.trim() && r.definition.length <= 4000 && !/[?？]/.test(r.definition)
      && typeof r.reason === "string" && r.reason.trim() && r.reason.length <= 500
      && answer?.evidence.some(e => e.source_id === r.source_id && e.source_id.startsWith("preference:"))
      ? { source_id: r.source_id, definition: r.definition, reason: r.reason } : undefined;
    try {
      const response = await fetch(repositoryUrl(id, "twin-events"), {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope, question, reply: answer?.reply ?? "No answer released.", status: answer?.status ?? "failed", questions, recommendation })
      });
      await response.body?.cancel();
      if (!response.ok) throw Error(String(response.status));
    } catch (error) {
      console.warn("[IDT] Could not record interaction", { scope, reason: error instanceof Error ? error.message : "storage" });
    }
  }
}
