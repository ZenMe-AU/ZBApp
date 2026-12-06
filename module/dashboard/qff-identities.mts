/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

type JsonObject = Record<string, unknown>;
export type QffIdentity = {
  identityId: string;
  displayName: string;
  location?: string;
  snapshot: {
    revision: string;
    identity_revision: string;
    profile_revision: string;
    profile: {
      identity: JsonObject & { identity_id: string };
      properties: JsonObject & { identity_id: string; preferences: JsonObject[] };
      relations: JsonObject & { identity_id: string; relations: JsonObject[] };
    };
  };
};

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === "object" && !Array.isArray(value);
const identityIdPattern = /^[a-z0-9_-]+$/i;

export function configuredIdentityIds(settings: NodeJS.ProcessEnv): string[] {
  const ids = settings.AGENTS?.split(",").map(id => id.trim()) ?? [];
  if (!ids.length || ids.length > 4 || ids.some(id => !identityIdPattern.test(id))) {
    throw new Error("Set AGENTS to 1–4 comma-separated QFF identity IDs in Dashboard local.settings.json or the environment.");
  }
  if (new Set(ids).size !== ids.length) throw new Error("AGENTS contains duplicate QFF identity IDs.");
  return ids;
}

export function repositoryUrl(settings: NodeJS.ProcessEnv): URL {
  try {
    const url = new URL(settings.QFF_IDENTITY_API_URL ?? "http://127.0.0.1:7181");
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
      throw new Error();
    }
    return url;
  } catch {
    throw new Error("QFF_IDENTITY_API_URL must be an HTTP(S) origin without credentials, a path, query, or fragment.");
  }
}

export function validateSnapshot(value: unknown, id: string): QffIdentity["snapshot"] {
  const invalid = () => new Error(`QFF returned an invalid or mismatched profile for ${id}.`);
  if (!isObject(value) || ["revision", "identity_revision", "profile_revision"].some(key => typeof value[key] !== "string" || !value[key])
    || !isObject(value.profile)) throw invalid();
  const { identity, properties, relations } = value.profile;
  if (!isObject(identity) || !isObject(properties) || !isObject(relations)
    || [identity, properties, relations].some(document => document.identity_id !== id)
    || !Array.isArray(properties.preferences) || !properties.preferences.every(isObject)
    || !Array.isArray(relations.relations) || !relations.relations.every(isObject)
    || [identity.name, identity.location].some(field => field !== undefined && typeof field !== "string")) throw invalid();
  // Return the documented source documents only, not optional scripted test context.
  return {
    revision: value.revision as string,
    identity_revision: value.identity_revision as string,
    profile_revision: value.profile_revision as string,
    profile: {
      identity: identity as QffIdentity["snapshot"]["profile"]["identity"],
      properties: properties as QffIdentity["snapshot"]["profile"]["properties"],
      relations: relations as QffIdentity["snapshot"]["profile"]["relations"],
    },
  };
}

/** Read only the configured identities, in configuration order; never provision Quest profiles or call an LLM. */
export async function loadQffIdentities(settings: NodeJS.ProcessEnv, fetchFn: typeof fetch = fetch): Promise<QffIdentity[]> {
  const ids = configuredIdentityIds(settings);
  const base = repositoryUrl(settings);
  return Promise.all(ids.map(async id => {
    let response: Response;
    try {
      response = await fetchFn(new URL(`/api/v1/profiles/${encodeURIComponent(id)}`, base), {
        method: "GET", headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new Error(`Could not load QFF identity ${id}. Check IdentityRepository connectivity and retry.`);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      if (response.status === 404) throw new Error(`QFF identity ${id} was not found. Check AGENTS; no replacement identity was selected.`);
      throw new Error(`Could not load QFF identity ${id} (HTTP ${response.status}). Check IdentityRepository and retry.`);
    }
    let data: unknown;
    try { data = await response.json(); }
    catch { throw new Error(`Could not read QFF identity ${id}. The response was invalid or interrupted; retry.`); }
    const snapshot = validateSnapshot(data, id);
    const { name, location } = snapshot.profile.identity;
    return {
      identityId: id,
      displayName: typeof name === "string" && name.trim() ? name.trim() : id,
      ...(typeof location === "string" && location.trim() ? { location: location.trim() } : {}),
      snapshot,
    };
  }));
}
