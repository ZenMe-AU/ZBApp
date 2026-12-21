import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { loadBuddyContext } from "./buddy-context.ts";
import type { BuddyMemory, Preference, SavedBuddyProposal } from "./contracts.ts";
import { categoryFields, samePreference } from "./buddy-preferences.ts";
import { applyChatQuestions } from "./missing-info.ts";
import { etag, replaceJson, RequestError, validateIdentity, validatePreference, verifyIdentityOwner } from "./repository.ts";

type Context = Awaited<ReturnType<typeof loadBuddyContext>>;
const key = (s: string) => s.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ").replace(/[.!。！]+$/, "");
const invalid = (): never => { throw new RequestError(422, "Buddy couldn't verify this profile change. Please clarify or try again."); };
const conflict = (): never => { throw new RequestError(409, "Review the existing entry before changing its meaning or context."); };
// Conservative guard for common recommendation questions without punctuation.
// Semantic classification still belongs to the model and reviewed extraction.
export const asksForAdvice = (text: string) => /\b(?:should|could|would|can)\s+i\b|\bdo\s+i\s+(?:need|have|want)\s+to\b/iu.test(text);

export function planLearning(context: Context, output: Record<string, unknown>, reply: string, followUps: string[] = [], reviewedClauses = false) {
  const { snapshot, payload } = context;
  const updates = output.profile_updates ?? [];
  const question = output.clarification ?? undefined;
  if (question !== undefined && (typeof question !== "string" || !question.trim() || question.length > 500
    || !reply.includes(question) || !/[?？]$/.test(question.trim()))) return invalid();
  if (!Array.isArray(updates)) return invalid();
  const details = [...snapshot.profile.identity.details ?? []];
  const preferences = structuredClone(snapshot.profile.properties.preferences);
  const learned: { preference: Preference; evidence: string }[] = [];
  const answers: { id: string; source: string; quote: string }[] = [];
  // Compound statements must be partitioned into exact, non-overlapping clauses.
  const remaining = new Map(payload.current_statements.map(s => [s.id, s.text.trim()]));
  const touched = new Set<number>();
  let changed = 0;
  for (const item of updates) {
    if (!item || !Number.isInteger(item.source) || typeof item.label !== "string"
      || !item.label.trim() || item.label.length > 120 || !["attribute", "want", "goal", "like", "dislike", "neutral"].includes(item.kind)
      || Object.keys(item).some(k => !["kind", "label", "source", "quote", "source_preference_id", "answer_ref"].includes(k))) return invalid();
    const rest = remaining.get(item.source);
    if (!rest || (!reviewedClauses && (/[?？]/.test(rest) || asksForAdvice(rest)))) return invalid();
    const quote = item.quote === undefined ? rest : item.quote;
    if (typeof quote !== "string" || !quote.trim() || (!reviewedClauses && (/[?？]/.test(quote) || asksForAdvice(quote))) || !(reviewedClauses ? rest.includes(quote) : rest.startsWith(quote)) || !/\p{L}/u.test(quote)) return invalid();
    remaining.set(item.source, rest.slice(rest.indexOf(quote) + quote.length).replace(/^[\s,;]+(?:and\s+)?/iu, ""));
    touched.add(item.source);
    const label: string = item.label.trim();
    if (/[?？]/.test(label) || label.match(/\d+(?:[.,]\d+)*/g)?.some(n => !quote.includes(n))) return invalid();
    let source = "identity.details";
    const active = preferences.filter(p => !p.superseded_by);
    const duplicate = active.find(p => p.definition.split("\n").some(line => key(line) === key(quote)));
    const knownFact = details.some(d => key(d.value) === key(quote));
    // Changing categories requires a reviewed move, not a second copy.
    if (item.kind === "attribute" ? duplicate : knownFact) return conflict();
    if (item.kind === "attribute") {
      if (item.source_preference_id != null) return invalid();
      if (!knownFact) {
        if (details.some(d => key(d.label) === key(label))) return conflict();
        details.push({ label, value: quote });
        changed++;
      }
    } else {
      const current = active.find(p => p.preference_id === item.source_preference_id);
      if (item.source_preference_id != null && !current) return invalid();
      const affinity = item.kind === "dislike" ? -1 : item.kind === "neutral" ? 0 : 1;
      const fields = categoryFields(item.kind === "neutral" ? "like" : item.kind);
      if (current && (current.kind !== fields.kind || current.want_type !== fields.want_type
        || current.personas.some(a => Math.sign(a.affinity) !== affinity))) return conflict();
      if (duplicate && ((current && duplicate.preference_id !== current.preference_id) || duplicate.kind !== fields.kind
        || duplicate.want_type !== fields.want_type || duplicate.personas.some(a => Math.sign(a.affinity) !== affinity))) return conflict();
      let saved = duplicate;
      if (!saved) {
        // Drop a redundant general statement only when its words survive in order.
        const words = key(quote).split(" ");
        let cursor = 0;
        const covered = current && !current.definition.includes("\n") && key(current.definition).split(" ").every(word => {
          const found = words.indexOf(word, cursor);
          cursor = found + 1;
          return found >= 0;
        });
        const input = { ...fields, keyword: current?.keyword ?? label,
          definition: current && !covered ? current.definition + "\n" + quote : quote,
          personas: current?.personas ?? [{ persona: "", affinity }] };
        validatePreference(input);
        if (active.some(p => p !== current && samePreference(input, p))) return conflict();
        saved = { ...input, preference_id: current?.preference_id ?? randomUUID() };
        if (current) Object.assign(current, saved);
        else preferences.push(saved);
        changed++;
      }
      learned.push({ preference: saved, evidence: quote });
      source = "preference." + saved.preference_id;
    }
    if (item.answer_ref != null) {
      const group = payload.missing_info.groups.find(g => g.answer_ref === item.answer_ref && g.status === "open");
      if (!group) return invalid();
      answers.push({ id: group.question_id, source, quote });
    }
  }
  if (!reviewedClauses && [...touched].some(id => remaining.get(id))) return invalid();
  validateIdentity({ details });
  return { snapshot, preferences, details, learned, answers, question, followUps, changed };
}

type Plan = ReturnType<typeof planLearning>;
export async function saveLearning(folder: string, id: string, plan: Plan, memory: BuddyMemory, proposed: SavedBuddyProposal[]) {
  const { snapshot, preferences, details, learned, changed } = plan;
  await verifyIdentityOwner(folder, id);
  const stale = () => { throw new RequestError(412, "Your profile changed while Buddy was replying. Please retry."); };
  if (learned.length || changed) {
    await replaceJson(join(folder, id + "-identity.json"), async raw => {
      if (etag(raw) !== snapshot.identity_revision) stale();
      await replaceJson(join(folder, id + "-properties.json"), text => {
        if (etag(text) !== snapshot.revision) stale();
        if (JSON.stringify(preferences) !== JSON.stringify(snapshot.profile.properties.preferences))
          return { ...JSON.parse(text), preferences };
      });
      if (details.length !== (snapshot.profile.identity.details?.length ?? 0)) return { ...JSON.parse(raw), details };
    });
  }
  if (plan.answers.length || plan.followUps.length || plan.question) await applyChatQuestions(folder, id, plan.answers, plan.question, { priorities: [], followUps: plan.followUps });
  // Resolution records the user's own statement, not approval of the AI's suggested wording.
  function resolved(p: SavedBuddyProposal) {
    if (p.status !== "pending" || p.target_contact_id || p.category === "contact" || p.category === "identity") return false;
    const match = learned.find(({ preference, evidence }) => samePreference(preference, p.preference)
      || (key(evidence) === key(p.evidence) && samePreference({ ...preference, keyword: p.preference.keyword }, p.preference)
        && (!p.source || p.source.preference_id === preference.preference_id)));
    if (!match) return false;
    p.status = "resolved";
    p.preference_id = match.preference.preference_id;
    p.resolved_at = new Date().toISOString();
    return true;
  }
  memory.proposals.forEach(resolved);
  return proposed.filter(p => !resolved(p));
}
