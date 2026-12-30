/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { readMatchingProfile, etag, RequestError, verifyIdentityOwner } from "./repository.ts";
import type { Identity, Preference } from "./contracts.ts";

const record = (value: unknown): value is Record<string, any> => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const invalid = () => new RequestError(422, "The digital twin source records are invalid. Check this fixture's identity, preferences and external input.");

// Read only the documented source files. Buddy, contacts and test narratives never enter IDT.
export async function readTwinSnapshot(folder: string, id: string, includeProfile: boolean | "research" = false) {
  const sources: { id: string; kind: "identity" | "preference" | "observation"; text: string;
    research_kind?: "interest" | "goal" | "wish"; source_identity_id?: string; source_type?: string; created_at?: string; status?: string; confidence?: number }[] = [];
  if (includeProfile === "research") {
    const { profile, profile_revision } = await readMatchingProfile(folder, id);
    for (const p of profile.properties.preferences) sources.push({
      id: "preference:" + p.preference_id, kind: "preference" as const,
      research_kind: p.kind === "interest" ? "interest" : p.want_type,
      text: p.keyword + ": " + p.definition + "\nContexts and signed affinities: " + JSON.stringify(p.personas),
    });
    return { context: { identity_id: id, display_name: profile.identity.name || id, identity_revision: profile_revision,
      input_revision: etag(""), sources, private_topics: [], include_profile: false },
      identity: profile.identity, preferences: profile.properties.preferences, observations: [] as Record<string, unknown>[] };
  }
  await verifyIdentityOwner(folder, id);
  async function read(kind: string, optional = false) {
    const file = join(folder, `${id}-${kind}.json`);
    try {
      const stat = await lstat(file);
      if (!stat.isFile() || stat.size > 5 * 1024 * 1024) throw invalid();
      return await readFile(file, "utf8");
    } catch (error) {
      if (optional && (error as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw error;
    }
  }
  const [identityText, propertiesText, relationsText, inputText] = await Promise.all([
    read("identity"), read("properties"), read("relations"), read("input", true),
  ]);
  let identity: Identity, preferences: Preference[], relations: any, input: any;
  try {
    identity = JSON.parse(identityText);
    const properties = JSON.parse(propertiesText);
    relations = JSON.parse(relationsText);
    input = inputText ? JSON.parse(inputText) : { version: 1, identity_id: id, inputs: [] };
    if (identity.identity_id !== id || properties.identity_id !== id || relations.identity_id !== id
      || input.identity_id !== id || input.version !== 1 || !Array.isArray(input.inputs)
      || !Array.isArray(properties.preferences) || !Array.isArray(relations.relations)) throw invalid();
    preferences = properties.preferences;
  } catch { throw invalid(); }
  if (text(identity.name)) sources.push({ id: "identity:name", kind: "identity", text: identity.name });
  if (includeProfile) {
    for (const key of ["summary", "occupation", "location", "age", "gender"] as const) {
      const value = identity[key];
      if (text(value) || typeof value === "number") sources.push({ id: `identity:${key}`, kind: "identity", text: `${key}: ${value}` });
    }
    for (const [index, detail] of (identity.details ?? []).entries()) {
      if (!record(detail) || !text(detail.label) || !text(detail.value)) throw invalid();
      sources.push({ id: `identity:detail:${index}`, kind: "identity", text: `${detail.label}: ${detail.value}` });
    }
  }
  for (const preference of preferences) {
    if (!record(preference) || !text(preference.preference_id)) throw invalid();
    if (preference.superseded_by) continue;
    if (!text(preference.keyword) || !text(preference.definition) || !["interest", "want", "value", "boundary"].includes(preference.kind)
      || !Array.isArray(preference.personas) || preference.personas.some(a => !record(a) || typeof a.persona !== "string" || !Number.isFinite(a.affinity) || Math.abs(a.affinity) > 1)) throw invalid();
    sources.push({ id: `preference:${preference.preference_id}`, kind: "preference",
      text: `${preference.keyword}: ${preference.definition}\nKind: ${preference.kind}${preference.want_type ? ` (${preference.want_type})` : ""}\nContexts and signed affinities: ${JSON.stringify(preference.personas)}` });
  }
  const inputIds = new Set<string>();
  for (const item of input.inputs) {
    if (!record(item) || !text(item.input_id) || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(item.input_id)
      || inputIds.has(item.input_id) || item.identity_id !== id || !text(item.source_identity_id) || item.source_identity_id === id
      || !text(item.source_type) || !text(item.input_type) || !(text(item.content) || record(item.content))
      || !text(item.created_at) || !Number.isFinite(Date.parse(item.created_at))
      || !["received", "validated", "incorporated", "rejected"].includes(item.status)
      || (item.confidence !== undefined && (typeof item.confidence !== "number" || !Number.isFinite(item.confidence) || item.confidence < 0 || item.confidence > 1))) throw invalid();
    inputIds.add(item.input_id);
    if (item.status === "rejected" || item.superseded_by) continue;
    sources.push({ id: `input:${item.input_id}`, kind: "observation",
      text: `${item.input_type}: ${typeof item.content === "string" ? item.content : JSON.stringify(item.content)}${item.context ? `\nContext: ${JSON.stringify(item.context)}` : ""}`,
      source_identity_id: item.source_identity_id, source_type: item.source_type,
      created_at: item.created_at, status: item.status, ...(item.confidence === undefined ? {} : { confidence: item.confidence }) });
  }
  if (new Set(sources.map(s => s.id)).size !== sources.length) throw invalid();
  // With no authenticated recipient in this preview, honor every recorded private topic.
  const privateTopics = relations.relations.flatMap((relation: unknown) => {
    if (!record(relation) || (relation.topics_private !== undefined && (!Array.isArray(relation.topics_private) || !relation.topics_private.every(text)))) throw invalid();
    return relation.topics_private ?? [];
  }) as string[];
  return { context: { identity_id: id, display_name: identity.name || id,
    identity_revision: etag(JSON.stringify([identityText, propertiesText, relationsText])), input_revision: etag(inputText),
    sources, private_topics: [...new Set(privateTopics)], include_profile: includeProfile },
    identity, preferences: preferences.filter(p => !p.superseded_by),
    observations: input.inputs.filter((item: any) => item.status !== "rejected" && !item.superseded_by) as Record<string, unknown>[] };
}

export async function readTwinSource(folder: string, id: string, includeProfile: boolean | "research" = false) {
  return (await readTwinSnapshot(folder, id, includeProfile)).context;
}
