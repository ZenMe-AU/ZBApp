/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { jsonBody } from "./http.ts";
import { fixtureId, MatcherError, record, text, type CandidateSnapshot, type MatchingCandidate, type MatchingSource } from "./contracts.ts";

function candidateFromProfile(data: unknown, id: string): MatchingCandidate {
  const invalid = () => new MatcherError(502, "This fixture's profile could not be read consistently.");
  if (!record(data) || !text(data.profile_revision) || !record(data.profile)) throw invalid();
  const { identity, properties } = data.profile;
  if (!record(identity) || identity.identity_id !== id || !record(properties) || properties.identity_id !== id
    || !Array.isArray(properties.preferences)) throw invalid();
  const sources: MatchingSource[] = [];
  // Knowing an attribute does not authorize using it for matching. Names remain display metadata only.
  const preferences = new Set<string>();
  for (const item of properties.preferences) {
    if (!record(item) || !text(item.preference_id) || preferences.has(item.preference_id)) throw invalid();
    preferences.add(item.preference_id);
    if (item.superseded_by || !(item.kind === "interest" || (item.kind === "want" && (item.want_type === "goal" || item.want_type === "wish")))) continue;
    if (!text(item.keyword) || !text(item.definition)
      || !Array.isArray(item.personas) || item.personas.some(a => !record(a) || typeof a.persona !== "string"
        || typeof a.affinity !== "number" || !Number.isFinite(a.affinity) || Math.abs(a.affinity) > 1)
      || (item.want_type !== undefined && !["wish", "goal"].includes(item.want_type as string))) throw invalid();
    sources.push({ source_id: `preference:${item.preference_id}`, kind: "preference",
      text: `${item.keyword}: ${item.definition}\nKind: ${item.kind}${item.want_type ? ` (${item.want_type})` : ""}\nContexts and signed affinities: ${JSON.stringify(item.personas.map(({ persona, affinity }) => ({ persona, affinity })))}` });
  }
  return { identity_id: id, display_name: text(identity.name) ? identity.name : id, profile_revision: data.profile_revision, sources };
}

// Read every fixture through the repository API; request only display metadata and matching preferences.
export async function loadCandidateSnapshot(env = process.env, fetchFn: typeof fetch = fetch): Promise<CandidateSnapshot> {
  if (env.QFF_FIXTURE_MODE !== "1" || env.WEBSITE_SITE_NAME) throw new MatcherError(503, "Local fixture mode is required.");
  let base: URL;
  try { base = new URL(env.QFF_IDENTITY_API_URL || "http://127.0.0.1:7181"); }
  catch { throw new MatcherError(503, "Configure the Identity Repository URL for Matcher."); }
  if (!["http:", "https:"].includes(base.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)
    || base.username || base.password || base.search || base.hash) throw new MatcherError(503, "The fixture Identity Repository URL must use loopback.");
  async function get(path: string) {
    try {
      const response = await fetchFn(new URL(path, base), { method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000), headers: { Accept: "application/json" } });
      if (!response.ok) { await response.body?.cancel(); throw new Error("Repository request failed"); }
      return await jsonBody(response.body, 5 * 1024 * 1024);
    } catch (error) {
      if (error instanceof MatcherError) throw error;
      throw new MatcherError(502, "Matcher could not read fixture data from Identity Repository.");
    }
  }
  const list = await get("/api/v1/profiles");
  if (!record(list) || !Array.isArray(list.profile_ids) || !list.profile_ids.every(fixtureId)
    || new Set(list.profile_ids).size !== list.profile_ids.length) throw new MatcherError(502, "Identity Repository returned an invalid fixture list.");
  const snapshot: CandidateSnapshot = { total_identities: list.profile_ids.length, candidates: [], errors: [] };
  for (const id of list.profile_ids) {
    try { snapshot.candidates.push(candidateFromProfile(await get(`/api/v1/profiles/${encodeURIComponent(id)}?scope=matching`), id)); }
    catch { snapshot.errors.push({ identity_id: id, message: "This fixture could not be read. It has not been classified as a non-match." }); }
  }
  return snapshot;
}
