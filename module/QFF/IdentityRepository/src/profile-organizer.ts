import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { readBuddyMemory, updateBuddyMemory } from "./buddy-memory.ts";
import { applyChatQuestions, missingInfoRows, readMissingInfo, type QuestionReview } from "./missing-info.ts";
import type { Identity, PersonalDetail, Preference, PreferenceInput } from "./contracts.ts";
import type { BuddyProvider } from "./buddy-provider.ts";
import { categoryFields, samePreference } from "./buddy-preferences.ts";
import { etag, readProfile, replaceJson, RequestError, validateIdentity, validatePreference } from "./repository.ts";
import { readOrganizerPrompt } from "./organizer-prompt.ts";

type Item = PersonalDetail & { kind: "attribute" | "goal" | "like" | "dislike" | "neutral"; sources: number[] };
type Snapshot = Awaited<ReturnType<typeof readProfile>>;
const key = (s: string) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const numbers = (s: string): string[] => s.match(/\d+(?:[.,]\d+)*/g) ?? [];
function incomplete(): never {
  throw new RequestError(422, "Buddy could not account for every detail. Nothing was changed. Try again or split the text.");
}

export function organizerInput(source: PersonalDetail) {
  const sentences = source.value.split(/(?<=[.!?。！？])\s+|\n+/u).filter(Boolean).map((text, i) => ({ id: i + 1, text }));
  return { label: source.label, sentences };
}

function checkedItems(source: PersonalDetail, result: unknown): Item[] {
  const items = (result as { items?: Item[] })?.items;
  if (!Array.isArray(items)) incomplete();
  const { sentences } = organizerInput(source);
  if (!items.length && sentences.length > 1) incomplete();
  if (!items.length) return [];
  const covered = new Set<number>();
  for (const item of items) {
    if (!item || !["attribute", "goal", "like", "dislike", "neutral"].includes(item.kind)
      || typeof item.label !== "string" || typeof item.value !== "string"
      || !Array.isArray(item.sources) || !item.sources.length) incomplete();
    const evidence = item.sources.map(n => {
      if (!Number.isInteger(n) || !sentences[n - 1]) incomplete();
      covered.add(n);
      return sentences[n - 1].text;
    }).join(" ");
    if (numbers(item.value + " " + item.label).some(n => !numbers(evidence).includes(n))) incomplete();
    if (item.kind === "attribute" && (key(source.value) === key(item.value) || /[.!?。！？]\s+\p{L}/u.test(item.value))) incomplete();
  }
  if (covered.size !== sentences.length
    || numbers(source.value).some(n => !items.some(item => numbers(item.value).includes(n)))) incomplete();
  return items.filter((item, i) => items.findIndex(other => other.kind === item.kind && key(other.label) === key(item.label) && key(other.value) === key(item.value)) === i);
}

export function planOrganization(snapshot: Snapshot, index: number, result: unknown) {
  const identity = snapshot.profile.identity as Identity;
  const details = [...identity.details ?? []];
  const source = details[index];
  if (!source) throw new RequestError(404, "Select an existing attribute.");
  const items = checkedItems(source, result);
  if (items.length) details.splice(index, 1);
  const active = (snapshot.profile.properties.preferences as unknown as Preference[]).filter(p => !p.superseded_by);
  const additions: PreferenceInput[] = [];
  const conflict = () => { throw new RequestError(409, "A similar entry already exists. Review it before organizing this attribute."); };
  for (const { kind, label, value } of items) {
    if (kind === "attribute") {
      if (details.some(d => key(d.label) === key(label) && key(d.value) === key(value))) continue;
      if ([identity.location, identity.occupation].some(v => v && key(v) === key(value))) continue;
      if (details.some(d => key(d.label) === key(label) || key(d.value) === key(value))) conflict();
      details.push({ label, value });
    } else {
      const p = { ...categoryFields(kind === "neutral" ? "like" : kind), keyword: label, definition: value, personas: [{ persona: "", affinity: kind === "dislike" ? -1 : kind === "neutral" ? 0 : 1 }] };
      validatePreference(p);
      const existing = [...active, ...additions].find(a => samePreference(a, p) || key(a.definition) === key(value) || key(a.keyword) === key(label));
      if (!existing) additions.push(p);
      else if (!samePreference(existing, p) || key(existing.definition) !== key(value)) conflict();
    }
  }
  validateIdentity({ details });
  return { source, items, details, additions, revision: snapshot.revision, identityRevision: snapshot.identity_revision };
}

async function reviewData(folder: string, id: string) {
  const buddy = await readBuddyMemory(folder, id);
  const missing = await readMissingInfo(folder, id);
  const snapshot = await readProfile(folder, id);
  const { details = [], name, location, occupation, summary, age, gender } = snapshot.profile.identity as Identity;
  const preferences = (snapshot.profile.properties.preferences as unknown as Preference[]).filter(p => !p.superseded_by);
  const recommendations = buddy.memory.proposals.filter(p => p.status === "pending" && !p.target_contact_id && (p.preference || p.proposal_type === "identity_update"));
  const questions = missingInfoRows(missing.data).filter(q => q.status === "open");
  const context = {
    profile: { name, location, occupation, summary, age, gender },
    attributes: details.map((d, i) => ({ id: i + 1, ...organizerInput(d) })),
    preferences: preferences.map(({ keyword, definition, kind, want_type, personas }, i) => ({ id: i + 1, keyword, definition, kind, want_type, personas })),
    recommendations: recommendations.map((p, i) => ({ id: i + 1, priority: p.priority ?? 1, proposed: p.proposal_type === "identity_update" ? p.identity_update : p.preference })),
    questions: questions.map(({ question, priority, request_count }, i) => ({ id: i + 1, question, priority, request_count }))
  };
  return { context, snapshot, preferences, recommendations, questions, buddy, missing };
}

type Data = Awaited<ReturnType<typeof reviewData>>;
type Change = { type: string; attribute?: number; preference?: number; preferences?: number[]; question?: number;
  recommendation?: number; priority?: 1 | 2; text?: string; reason?: string; quote?: string;
  kind?: "like" | "dislike" | "goal" | "want"; label?: string; value?: string };
type Row = { title: string; before: string; after: { title: string; text: string }[] };

function ref<T>(items: T[], n?: number): T {
  if (!n || !Number.isInteger(n) || !items[n - 1]) incomplete();
  return items[n - 1];
}
function checkedText(value?: string) {
  if (typeof value !== "string" || !value.trim() || value.length > 500) incomplete();
  return value.trim();
}

function planReview(data: Data, result: unknown) {
  const changes = (result as { changes?: Change[] })?.changes;
  if (!Array.isArray(changes)) incomplete();
  const { snapshot, preferences, recommendations, questions, buddy, missing } = structuredClone(data);
  const identity = snapshot.profile.identity as Identity;
  const originals = [...identity.details ?? []];
  const sources: PersonalDetail[] = [];
  const moved: Preference[] = [];
  const all = snapshot.profile.properties.preferences as unknown as Preference[];
  const review: QuestionReview = { revision: missing.revision, priorities: [], followUps: [] };
  const answers: { id: string; source: string; quote: string }[] = [];
  const proposals = buddy.memory.proposals;
  const rows: Row[] = [];
  const priorityName = (n: number) => n === 2 ? "High priority" : "Normal priority";
  const used = new Set<string>();
  const claim = (id: string) => {
    if (used.has(id)) incomplete();
    used.add(id);
  };
  const pendingQuestion = (p: typeof recommendations[number]) => {
    const value = p.proposal_type === "identity_update" ? p.identity_update.value : p.preference?.definition;
    return typeof value === "string" && /[?？]$/.test(value.trim()) ? value.trim() : undefined;
  };
  for (const c of changes) {
    if (!c || typeof c !== "object") incomplete();
    if (c.type === "split") {
      const source = ref(originals, c.attribute);
      claim("attribute" + c.attribute);
      const plan = planOrganization(snapshot, identity.details!.indexOf(source), c);
      if (!plan.items.length) continue;
      sources.push(source);
      identity.details = plan.details;
      all.push(...plan.additions.map(p => ({ ...p, preference_id: randomUUID() })));
      rows.push({ title: source.label, before: source.value, after: plan.items.map(item => ({
        title: ({ attribute: "Attribute", like: "Like", dislike: "Dislike", neutral: "Preference", goal: "Goal" })[item.kind] + " · " + item.label, text: item.value
      })) });
    } else if (c.type === "attribute") {
      const p = ref(preferences, c.preference);
      if (all.some(other => other.superseded_by === p.preference_id) || !["interest", "want"].includes(p.kind) || p.personas.some(a => a.persona.trim())
        || /[?？]/.test(p.definition) || organizerInput({ label: p.keyword, value: p.definition }).sentences.length !== 1
        || recommendations.some(r => r.source?.preference_id === p.preference_id)) incomplete();
      claim(p.preference_id);
      const label = checkedText(c.label);
      const details = identity.details ??= [];
      if (!details.some(d => key(d.value) === key(p.definition))) {
        if (details.some(d => key(d.label) === key(label))) incomplete();
        details.push({ label, value: p.definition });
        validateIdentity({ details });
      }
      moved.push(p);
      all.splice(all.indexOf(p), 1);
      rows.push({ title: "Move to Attributes", before: p.keyword + " · " + p.definition,
        after: [{ title: label, text: p.definition }, { title: "Reason", text: checkedText(c.reason) }] });
    } else if (c.type === "merge") {
      if (!Array.isArray(c.preferences) || c.preferences.length < 2) incomplete();
      const group = c.preferences.map(n => ref(preferences, n));
      const first = group[0];
      if (group.some(p => recommendations.some(r => r.source?.preference_id === p.preference_id))) continue;
      if (!["interest", "want"].includes(first.kind) || group.some(p => !samePreference(p, first) || p.kind !== first.kind || p.want_type !== first.want_type
        || JSON.stringify(p.personas) !== JSON.stringify(first.personas))) incomplete();
      const merged = { kind: first.kind, ...(first.want_type ? { want_type: first.want_type } : {}),
        keyword: first.keyword, personas: first.personas, definition: [...new Set(group.map(p => p.definition))].join(" ") };
      validatePreference(merged);
      const preference_id = randomUUID();
      for (const p of group) {
        claim(p.preference_id);
        p.superseded_by = preference_id;
      }
      all.push({ ...merged, preference_id });
      rows.push({ title: "Combine duplicates", before: group.map(p => p.keyword + " · " + p.definition).join("\n"), after: [{ title: merged.keyword, text: merged.definition }] });
    } else if (c.type === "recommend") {
      const source = ref(preferences, c.preference);
      if (!c.kind || !["like","dislike","goal","want"].includes(c.kind) || !["interest","want"].includes(source.kind)) incomplete();
      const definition = checkedText(c.value);
      const preference = { ...categoryFields(c.kind), keyword: checkedText(c.label), definition, personas: source.personas };
      if (/[?？]$/.test(definition) || ![1,2].includes(c.priority ?? 1)
        || numbers(source.definition).sort().join("|") !== numbers(definition).sort().join("|")
        || (c.kind === "dislike") !== source.personas.some(a => a.affinity < 0)) incomplete();
      validatePreference(preference);
      if (all.some(p => !p.superseded_by && key(p.definition) === key(definition) && p.kind === preference.kind && p.want_type === preference.want_type)
        || proposals.some(p => !p.target_contact_id && p.preference && (p.source?.preference_id === source.preference_id || samePreference(p.preference, preference)))) continue;
      claim(source.preference_id);
      const reason = checkedText(c.reason);
      proposals.push({ proposal_id: randomUUID(), category: c.kind, preference, evidence: source.definition, source, reason,
        similar: [], revision: snapshot.revision, status: "pending", created_at: new Date().toISOString(), priority: c.priority ?? 1,
        conversation_id: "organizer", request_id: randomUUID() });
      rows.push({ title: "New recommendation", before: source.definition, after: [{ title: preference.keyword, text: definition }, { title: "Reason", text: reason }] });
    } else if (c.type === "priority") {
      if (c.priority !== 1 && c.priority !== 2) incomplete();
      const reason = checkedText(c.reason);
      if (c.recommendation !== undefined) {
        const p = ref(recommendations, c.recommendation);
        if (pendingQuestion(p) || (p.priority ?? 1) === c.priority) continue;
        claim(p.proposal_id);
        p.priority = c.priority;
        rows.push({ title: "Recommendation", before: p.preference?.definition ?? p.reason, after: [{ title: priorityName(c.priority), text: reason }] });
      } else {
        const q = ref(questions, c.question);
        if (q.priority === c.priority * q.request_count) continue;
        claim(q.id);
        review.priorities.push({ id: q.id, priority: c.priority });
        rows.push({ title: "Missing Info", before: q.question, after: [{ title: priorityName(c.priority), text: reason }] });
      }
    } else if (c.type === "resolve") {
      const q = ref(questions, c.question), p = ref(preferences, c.preference);
      const quote = checkedText(c.quote);
      if (!p.definition.includes(quote) || p.superseded_by) incomplete();
      claim(q.id);
      answers.push({ id: q.id, source: "preference." + p.preference_id, quote });
      rows.push({ title: "Resolve Missing Info", before: q.question, after: [{ title: "Saved answer", text: p.definition }] });
    } else if (c.type === "discuss") {
      const text = checkedText(c.text);
      if (!/[?？]$/.test(text)) incomplete();
      if (missingInfoRows(missing.data).some(q => key(q.question) === key(text)) || review.followUps.some(q => key(q) === key(text))) continue;
      review.followUps.push(text);
      rows.push({ title: "Add to Missing Info", before: checkedText(c.reason), after: [{ title: "Question", text }] });
    } else incomplete();
  }
  if (answers.some(a => preferences.some(p => (p.superseded_by || moved.includes(p)) && a.source === "preference." + p.preference_id))) incomplete();
  for (const p of recommendations) {
    const pref = p.preference;
    const question = pendingQuestion(p);
    if (question) {
      if (question.length > 500) continue;
      if (!missingInfoRows(missing.data).some(q => key(q.question) === key(question))
        && !review.followUps.some(q => key(q) === key(question))) review.followUps.push(question);
      p.status = "resolved";
      p.resolved_at = new Date().toISOString();
      rows.push({ title: "Move question to Missing Info", before: question, after: [{ title: "Recommendation", text: "Remove from pending recommendations" }] });
      continue;
    }
    if (!pref || used.has(p.proposal_id)) continue;
    const match = all.find(a => !a.superseded_by && a.kind === pref.kind && a.want_type === pref.want_type
      && key(a.definition) === key(pref.definition) && JSON.stringify(a.personas) === JSON.stringify(pref.personas));
    if (!match) continue;
    p.status = "resolved";
    p.preference_id = match.preference_id;
    p.resolved_at = new Date().toISOString();
    rows.push({ title: "Resolve recommendation", before: pref.definition, after: [{ title: "Already saved", text: match.keyword }] });
  }
  return { rows, sources, moved, identity, all, proposals, review, answers, memoryRevision: buddy.revision };
}

type Plan = ReturnType<typeof planReview>;
const previews = new Map<string, { token: string; expires: number; revision: string; plan: Plan }>();
function stale(): never {
  throw new RequestError(412, "Your profile changed. Review the latest information first.");
}
async function applyReview(folder: string, id: string, data: Data, plan: Plan) {
  const { snapshot, buddy } = data;
  const { sources, all, review, answers, proposals } = plan;
  const changedPreferences = JSON.stringify(all) !== JSON.stringify(snapshot.profile.properties.preferences);
  const save = async () => {
    let revision = snapshot.revision;
    await replaceJson(join(folder, id + "-identity.json"), async raw => {
      if (etag(raw) !== snapshot.identity_revision) stale();
      revision = await replaceJson(join(folder, id + "-properties.json"), async text => {
        if (etag(text) !== snapshot.revision) stale();
        if (sources.length || plan.moved.length) await replaceJson(join(folder, id + "-organizer-sources.json"), original => {
          const history: (PersonalDetail & { preference?: Preference })[] = JSON.parse(original);
          for (const s of sources) if (!history.some(h => h.label === s.label && h.value === s.value)) history.push(s);
          for (const p of plan.moved) history.push({ label: p.keyword, value: p.definition, preference: p });
          return history;
        }, { initial: "[]", private: true });
        if (changedPreferences) return { ...JSON.parse(text), preferences: all };
      });
      if (sources.length || plan.moved.length) return { ...JSON.parse(raw), details: plan.identity.details };
    });
    if (answers.length || review.priorities.length || review.followUps.length)
      await applyChatQuestions(folder, id, answers, undefined, review);
    return revision;
  };
  if (JSON.stringify(proposals) === JSON.stringify(buddy.memory.proposals)) return save();
  await updateBuddyMemory(folder, id, async (memory, revision) => {
    if (revision !== buddy.revision) stale();
    const saved = await save();
    for (const p of proposals.slice(memory.proposals.length)) p.revision = saved;
    memory.proposals = proposals;
  });
}

export async function organizeProfile(folder: string, id: string, input: unknown, provider: () => BuddyProvider) {
  const body = input as { token?: string; revision?: string };
  for (const [owner, draft] of previews) if (draft.expires <= Date.now()) previews.delete(owner);
  const data = await reviewData(folder, id);
  const { snapshot, context } = data;
  if (body?.token) {
    const draft = previews.get(folder);
    if (!draft || draft.token !== body.token) throw new RequestError(409, "Review your profile again before saving.");
    previews.delete(folder);
    if (snapshot.profile_revision !== draft.revision || data.buddy.revision !== draft.plan.memoryRevision
      || data.missing.revision !== draft.plan.review.revision) stale();
    await applyReview(folder, id, data, draft.plan);
    return { saved: true };
  }
  if (snapshot.identity_revision !== body?.revision) stale();
  const buddy = provider();
  const prompt = readOrganizerPrompt();
  const result = await buddy.complete(prompt, context);
  let plan: Plan;
  try {
    plan = planReview(data, result);
  } catch (error) {
    if (!(error instanceof RequestError) || ![409, 422].includes(error.status)) throw error;
    const corrected = await buddy.complete(prompt + "\nRecheck references, labels, numbers and sentence coverage. Omit unsafe or conflicting changes.", { ...context, previousAttempt: result });
    plan = planReview(data, corrected);
  }
  const token = plan.rows.length ? randomUUID() : undefined;
  previews.delete(folder);
  if (token) previews.set(folder, { token, plan, revision: snapshot.profile_revision, expires: Date.now() + 600000 });
  return { token, rows: plan.rows };
}
