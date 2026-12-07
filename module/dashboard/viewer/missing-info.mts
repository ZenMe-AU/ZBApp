import { repositoryUrl } from "../qff-identities.mjs";

type Owner = { identityId: string; displayName: string };
export type MissingInfoRow = {
  id: string; identityId: string; displayName: string; questionId: string;
  question: string; missingInformation: string; reason: string; buddyQuestion: string; addedAt: string; status: string; preparation: string;
};

// The caller supplies configured identities or a validated run snapshot, never browser-supplied owner IDs.
export async function loadMissingInfo(owners: Owner[], settings: NodeJS.ProcessEnv, fetchFn: typeof fetch = fetch) {
  const base = repositoryUrl(settings);
  const results = await Promise.all(owners.map(async ({ identityId, displayName }) => {
    const owner = { identityId, displayName };
    try {
      const response = await fetchFn(new URL(`/api/v1/profiles/${encodeURIComponent(owner.identityId)}/missing-info`, base), {
        redirect: "error", signal: AbortSignal.timeout(10_000), headers: { Accept: "application/json" },
      });
      if (!response.ok) { await response.body?.cancel(); throw new Error(`HTTP ${response.status}`); }
      const { data } = await response.json();
      if (data?.identity_id !== owner.identityId || !Array.isArray(data.questions)
        || (data.buddy_questions !== undefined && !Array.isArray(data.buddy_questions))) throw new Error("Invalid ownership or data");
      const prepared = new Map<string, string>();
      for (const q of data.buddy_questions ?? []) {
        if (typeof q.question !== "string" || !Array.isArray(q.source_ids)) throw new Error("Invalid Buddy question");
        for (const id of q.source_ids) prepared.set(id, q.question);
      }
      const rows: MissingInfoRow[] = data.questions.map(q => {
        if (typeof q.question_id !== "string" || typeof q.question !== "string"
          || !Number.isFinite(Date.parse(q.first_seen_at)) || !["open", "resolved"].includes(q.status)) throw new Error("Invalid question");
        if ((q.missing_information !== undefined || q.reason !== undefined) && (typeof q.missing_information !== "string"
          || !q.missing_information.trim() || q.missing_information.length > 500 || typeof q.reason !== "string"
          || !q.reason.trim() || q.reason.length > 1000)) throw new Error("Invalid Missing Info explanation");
        const buddyQuestion = prepared.get(q.question_id) ?? "";
        return {
          id: `${owner.identityId}:${q.question_id}`, ...owner, questionId: q.question_id,
          question: q.question, missingInformation: q.missing_information ?? q.question,
          reason: q.reason ?? "Not recorded for this request.", buddyQuestion, addedAt: q.first_seen_at,
          status: q.status === "resolved" ? "Answered" : "Open",
          preparation: buddyQuestion ? "Ready" : q.rewrite_failed ? "Needs retry" : "Pending",
        };
      });
      return { rows, error: null };
    } catch {
      return { rows: [], error: { ...owner, message: "Could not load saved Missing Info." } };
    }
  }));
  return {
    rows: results.flatMap(r => r.rows).sort((a, b) => b.addedAt.localeCompare(a.addedAt) || a.id.localeCompare(b.id)),
    errors: results.flatMap(r => r.error ? [r.error] : []),
  };
}
