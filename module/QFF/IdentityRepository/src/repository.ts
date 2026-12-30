/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ContactSnapshot, ContactField, Identity, Preference, PreferenceInput } from "./contracts.ts";
import { newPreferenceDuplicate, samePreference, similarPreferences } from "./buddy-preferences.ts";
import { preferenceErrors, trimmedPreference, type FieldErrors } from "./preference-validation.ts";

export const fixtureRoot = process.env.QFF_IDENTITY_ROOT
  ? resolve(process.env.QFF_IDENTITY_ROOT)
  : fileURLToPath(new URL("../../Identities/", import.meta.url));
const profileIdPattern = /^[a-z0-9_-]+$/i;
export const contactIdPattern = /^[\p{L}\p{M}\p{N}_-]+$/u;
export function resolveContactId(value: unknown, status = 404) {
  if (typeof value !== "string" || !contactIdPattern.test(value) || value.length > 120) throw new RequestError(status, "Supply a valid contact ID.");
  return value;
}
const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class RequestError extends Error {
  status: number;
  fields?: FieldErrors;

  constructor(status: number, message: string, fields?: FieldErrors) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export function resolveFixtureIdentityId(externalId: unknown, status = 404) {
  if (typeof externalId !== "string" || !profileIdPattern.test(externalId)) {
    throw new RequestError(status, status === 404 ? "Profile not found." : "Supply a valid external_id.");
  }
  return externalId;
}

export async function createFixtureProfile(input: unknown, root = fixtureRoot) {
  if (!isRecord(input)) throw new RequestError(400, "Supply a profile object.");
  const identityId = resolveFixtureIdentityId(input.external_id, 400);
  const documents: Record<string, unknown> = {};
  const keys = ["identity", "relations", "properties"];
  if (Object.hasOwn(input, "personas")) keys.push("personas");
  for (const key of keys) {
    const document = input[key];
    if (!isRecord(document) || Object.hasOwn(document, "external_id")) {
      throw new RequestError(400, `Supply a ${key} object; external_id belongs at the request root.`);
    }
    if (Object.hasOwn(document, "identity_id") && document.identity_id !== identityId) {
      throw new RequestError(400, `The ${key} identity_id must match the resolved identity ID.`);
    }
    documents[key] = { ...document, identity_id: identityId };
  }
  await createProfile(identityId, documents, root);
  return identityId;
}

export async function profileIds(root = fixtureRoot, pattern = profileIdPattern) {
  const entries = await readdir(root, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  return entries.filter(entry => entry.isDirectory() && pattern.test(entry.name)).map(entry => entry.name.normalize("NFC")).sort();
}

export async function resolveProfileFolder(id: string, root = fixtureRoot, pattern = profileIdPattern) {
  if (!pattern.test(id)) throw new RequestError(404, "Profile not found.");
  const folder = join(root, id);
  try {
    if ((await lstat(folder)).isDirectory()
      && basename(await realpath(folder)).normalize("NFC") === id.normalize("NFC")
      && (await lstat(join(folder, `${id}-identity.json`))).isFile()) return folder;
  }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
  }
  throw new RequestError(404, "Profile not found.");
}

function parsePreferences(text: string, id: string) {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || parsed.identity_id !== id || !Array.isArray(parsed.preferences)) {
    throw new Error(`Invalid preferences fixture: ${id}`);
  }
  const preferences: Record<string, unknown>[] = [];
  for (const value of parsed.preferences) {
    if (!isRecord(value)) throw new Error(`Invalid preference in fixture: ${id}`);
    preferences.push(value);
  }
  return { ...parsed, preferences };
}

export const etag = (text: string) => `"${createHash("sha256").update(text).digest("hex")}"`;

export async function replaceJson(file: string, update: (original: string) => unknown | Promise<unknown>, options: { initial?: string, private?: boolean, maxBytes?: number } = {}) {
  const lockPath = `${file}.lock`;
  const lock = await open(lockPath, "wx").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "EEXIST") throw new RequestError(409, "A write is already in progress. Retry after reloading.");
    throw error;
  });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    const original = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" && options.initial !== undefined) return options.initial;
      throw error;
    });
    const next = await update(original);
    if (next === undefined) return etag(original);
    const json = JSON.stringify(next, null, 2) + "\n";
    const text = original.includes("\r\n") ? json.replaceAll("\n", "\r\n") : json;
    if (options.maxBytes && Buffer.byteLength(text) > options.maxBytes) throw new RequestError(413, "Buddy memory is full. Delete older conversations or diary entries before adding more.");
    await writeFile(temp, text, { flag: "wx", ...(options.private ? { mode: 0o600 } : {}) });
    await rename(temp, file);
    return etag(text);
  }
  finally {
    try {
      await rm(temp, { force: true });
    }
    finally {
      await lock.close();
      await rm(lockPath);
    }
  }
}

export async function migratePreferences(root = fixtureRoot) {
  for (const id of await profileIds(root)) {
    const folder = await resolveProfileFolder(id, root);
    await migrateContactsDirectory(folder, id);
    await replaceJson(join(folder, `${id}-properties.json`), (original) => {
      const parsed = parsePreferences(original, id);
      let changed = false;
      const ids = new Set<string>();
      for (const key of ["embedding_model", "kind_vectors"]) {
        if (Object.hasOwn(parsed, key)) {
          Reflect.deleteProperty(parsed, key);
          changed = true;
        }
      }
      for (const preference of parsed.preferences) {
        for (const key of ["embedding", "embedding_text", "embedding_input", "embedding_model"]) {
          if (Object.hasOwn(preference, key)) {
            delete preference[key];
            changed = true;
          }
        }
        if (!Object.hasOwn(preference, "preference_id")) {
          preference.preference_id = randomUUID();
          changed = true;
        }
        const key = preference.preference_id;
        if (typeof key !== "string" || !guid.test(key) || ids.has(key.toLowerCase())) {
          throw new Error(`Invalid or duplicate preference GUID in fixture: ${id}`);
        }
        ids.add(key.toLowerCase());
      }
      return changed ? parsed : undefined;
    });
  }
}

// External research shares the same allowlist as Matcher. Keep the owner payload separate.
// 데이터 필터링
export function matchingPreference(p: { kind?: unknown, want_type?: unknown, superseded_by?: unknown }) {
  return !p.superseded_by && (p.kind === "interest" || (p.kind === "want" && (p.want_type === "goal" || p.want_type === "wish")));
}

export async function readMatchingProfile(folder: string, id: string) {
  await verifyIdentityOwner(folder, id);
  const identity = JSON.parse(await readFile(join(folder, id + "-identity.json"), "utf8")) as Identity;
  const path = join(folder, id + "-properties.json");
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > 5 * 1024 * 1024) throw new RequestError(422, "Invalid preference source.");
  const data = parsePreferences(await readFile(path, "utf8"), id);
  const preferences = (data.preferences as unknown as Preference[]).filter(matchingPreference).map(p => ({
    preference_id: p.preference_id, kind: p.kind, want_type: p.want_type, keyword: p.keyword, definition: p.definition,
    personas: p.personas.map(({ persona, affinity }) => ({ persona, affinity })),
  }));
  return { profile_revision: etag(JSON.stringify(preferences)), profile: {
    identity: { identity_id: id, name: identity.name }, properties: { identity_id: id, preferences },
  } };
}

export async function readProfile(folder: string, id: string) {
  await verifyIdentityOwner(folder, id);
  const read = (kind: string) => readFile(join(folder, `${id}-${kind}.json`), "utf8");
  const [identity, relations, text, testContext, buddyMemory, missingInfo, buddyArchive, externalInput] = await Promise.all([
    read("identity"), read("relations"), read("properties"),
    read("test-context").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    }),
    read("buddy").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    }),
    read("missing-info").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    }),
    read("buddy-archive").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    }),
    read("input").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    }),
  ]);
  const contacts = await readContacts(folder, id);
  return {
    revision: etag(text),
    identity_revision: etag(identity),
    profile_revision: etag(JSON.stringify([identity, relations, text, testContext ?? null, ...(buddyMemory === undefined ? [] : [buddyMemory]), ...(buddyArchive === undefined ? [] : [buddyArchive]), ...(missingInfo === undefined ? [] : [missingInfo]), ...(externalInput === undefined ? [] : [externalInput]), contacts])),
    profile: {
      identity: JSON.parse(identity) as unknown,
      ...(testContext === undefined ? {} : { personas: JSON.parse(testContext) as unknown }),
      relations: JSON.parse(relations) as unknown,
      properties: parsePreferences(text, id),
    },
  };
}

export async function createProfile(id: string, input: unknown, root = fixtureRoot) {
  if (!profileIdPattern.test(id)) throw new RequestError(400, "Invalid profile ID.");
  if (!isRecord(input)) throw new RequestError(400, "Supply identity, relations and properties objects.");
  const required = ["identity", "relations", "properties"];
  for (const key of Object.hasOwn(input, "personas") ? [...required, "personas"] : required) {
    const document = input[key];
    if (!isRecord(document) || document.identity_id !== id) {
      throw new RequestError(400, `The ${key} identity_id must match the profile ID.`);
    }
  }

  const editableIdentity = Object.fromEntries(Object.entries(input.identity as Record<string, unknown>).filter(([key]) => ["name", "age", "gender", "location", "occupation", "summary", "details"].includes(key)));
  if (Object.keys(editableIdentity).length) validateIdentity(editableIdentity);
  const properties = parsePreferences(JSON.stringify(input.properties), id);
  const preferenceIds = new Set<string>();
  for (const preference of properties.preferences) {
    if (!Object.hasOwn(preference, "preference_id")) preference.preference_id = randomUUID();
    const preferenceId = preference.preference_id;
    if (typeof preferenceId !== "string" || !guid.test(preferenceId) || preferenceIds.has(preferenceId.toLowerCase())) {
      throw new RequestError(400, "Preferences must have unique GUID IDs.");
    }
    preferenceIds.add(preferenceId.toLowerCase());
  }

  await mkdir(root, { recursive: true });
  const temporary = join(root, `.create-${randomUUID()}`);
  const target = join(root, id);
  await mkdir(temporary);
  try {
    await mkdir(join(temporary, "contacts"));
    const documents = {
      identity: input.identity,
      ...(Object.hasOwn(input, "personas") ? { "test-context": input.personas } : {}),
      relations: input.relations,
      properties,
    };
    for (const [kind, value] of Object.entries(documents)) {
      await writeFile(join(temporary, `${id}-${kind}.json`), `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
    }
    try {
      await rename(temporary, target);
    }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EEXIST" || code === "ENOTEMPTY" || code === "EPERM") {
        try {
          await lstat(target);
          throw new RequestError(409, "Profile already exists.");
        }
        catch (targetError) {
          if (targetError instanceof RequestError) throw targetError;
          if ((targetError as NodeJS.ErrnoException).code !== "ENOENT") throw targetError;
        }
      }
      throw error;
    }
  }
  finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

export function validatePreference(input: unknown): asserts input is PreferenceInput {
  const fields = preferenceErrors(input);
  if (Object.keys(fields).length) throw new RequestError(400, Object.values(fields)[0], fields);
}

function rejectDuplicate(input: PreferenceInput, preferences: Preference[], current?: Preference) {
  const duplicate = newPreferenceDuplicate(input, preferences, current);
  if (duplicate) {
    const message = `“${duplicate.keyword}” already has the same title or description in this Category and Context. Edit the existing preference instead.`;
    throw new RequestError(409, message, { keyword: message });
  }
}

export function updatePreference(folder: string, id: string, preferenceId: string, revision: string | null, input: unknown) {
  if (!revision) throw new RequestError(428, "Supply the properties revision in If-Match.");
  if (!guid.test(preferenceId)) throw new RequestError(400, "Invalid preference GUID.");
  validatePreference(input);

  return replaceJson(join(folder, `${id}-properties.json`), (original) => {
    if (etag(original) !== revision) throw new RequestError(412, "Preferences changed. Reload before saving.");
    const parsed = parsePreferences(original, id);
    const preference = parsed.preferences.find(record => record.preference_id === preferenceId);
    if (!preference) throw new RequestError(404, "Preference not found.");
    const clean = trimmedPreference(input);
    rejectDuplicate(clean, parsed.preferences as unknown as Preference[], preference as unknown as Preference);
    Object.assign(preference, clean);
    if (input.kind !== "want") delete preference.want_type;
    return parsed;
  });
}

export async function addPreference(folder: string, id: string, revision: string | null, input: unknown) {
  if (!revision) throw new RequestError(428, "Supply the properties revision in If-Match.");
  validatePreference(input);
  const preference_id = randomUUID();
  const next = await replaceJson(join(folder, `${id}-properties.json`), (original) => {
    if (etag(original) !== revision) throw new RequestError(412, "Preferences changed. Reload before saving.");
    const parsed = parsePreferences(original, id);
    const clean = trimmedPreference(input);
    rejectDuplicate(clean, parsed.preferences as unknown as Preference[]);
    parsed.preferences.push({ ...clean, preference_id });
    return parsed;
  });
  return { preference_id, revision: next };
}

export async function commitBuddyApproval(folder: string, id: string, revision: string, proposalId: string,
  input: PreferenceInput, sourceId?: string, acknowledgeSimilar = false) {
  validatePreference(input);
  let preference_id: string = randomUUID();
  const next = await replaceJson(join(folder, `${id}-properties.json`), (original) => {
    const parsed = parsePreferences(original, id);
    const preferences = parsed.preferences as unknown as Preference[];
    const accepted = preferences.find(p => p.buddy_approval?.proposal_id === proposalId);
    if (accepted) { preference_id = accepted.preference_id; return undefined; }
    if (etag(original) !== revision) throw new RequestError(412, "Your preferences changed. Review the latest profile before approving this recommendation.");
    const source = sourceId ? preferences.find(p => p.preference_id === sourceId && !p.superseded_by) : undefined;
    if (sourceId && !source) throw new RequestError(409, "The original preference is no longer active. Request a fresh proposal.");
    const active = preferences.filter(p => !p.superseded_by && p.preference_id !== sourceId);
    if (active.some(p => samePreference(input, p))) throw new RequestError(409, "This preference is already saved. Archive this recommendation.");
    if (similarPreferences(input, active).length && !acknowledgeSimilar) throw new RequestError(409, "Review the similar preferences and confirm this is a separate preference.");
    if (source) source.superseded_by = preference_id;
    parsed.preferences.push({ ...trimmedPreference(input), preference_id, ...(sourceId ? { supersedes: sourceId } : {}),
      buddy_approval: { proposal_id: proposalId, approved_at: new Date().toISOString() } });
    return parsed;
  });
  return { preference_id, revision: next };
}

export function deletePreference(folder: string, id: string, preferenceId: string, revision: string | null) {
  if (!revision) throw new RequestError(428, "Supply the properties revision in If-Match.");
  if (!guid.test(preferenceId)) throw new RequestError(400, "Invalid preference GUID.");
  return replaceJson(join(folder, `${id}-properties.json`), (original) => {
    if (etag(original) !== revision) throw new RequestError(412, "Preferences changed. Reload before deleting.");
    const parsed = parsePreferences(original, id);
    const index = parsed.preferences.findIndex(p => p.preference_id === preferenceId);
    if (index < 0) throw new RequestError(404, "Preference not found.");
    parsed.preferences.splice(index, 1);
    return parsed;
  });
}

export function validateIdentity(input: unknown): asserts input is Record<string, unknown> {
  const textFields = ["name", "gender", "location", "occupation", "summary"];
  if (!isRecord(input) || !Object.keys(input).length
    || Object.keys(input).some(key => ![...textFields, "age", "details"].includes(key))) {
    throw new RequestError(400, "Supply editable identity fields only.");
  }
  for (const key of textFields) {
    if (Object.hasOwn(input, key) && input[key] !== null
      && (typeof input[key] !== "string" || input[key].length > (key === "summary" ? 4000 : 200))) {
      throw new RequestError(400, `Invalid ${key}.`);
    }
  }
  if (Object.hasOwn(input, "age") && input.age !== null
    && (typeof input.age !== "number" || !Number.isInteger(input.age) || input.age < 0 || input.age > 150)) {
    throw new RequestError(400, "Age must be a whole number from 0 to 150, or empty.");
  }
  if (Object.hasOwn(input, "details") && (!Array.isArray(input.details) || input.details.length > 50
    || !input.details.every((d: unknown) => isRecord(d) && Object.keys(d).every(k => ["label", "value"].includes(k))
      && typeof d.label === "string" && !!d.label.trim() && d.label.length <= 120
      && typeof d.value === "string" && !!d.value.trim() && d.value.length <= 4000))) {
    throw new RequestError(400, "Supply up to 50 personal details with a label and value.");
  }
  if (Array.isArray(input.details)) {
    const labels = input.details.map(d => (d as { label: string }).label.trim().normalize("NFKC").toLocaleLowerCase());
    if (new Set(labels).size !== labels.length) throw new RequestError(400, "Personal detail labels must be unique.");
  }
}

export function updateIdentity(folder: string, id: string, revision: string | null, input: unknown) {
  if (!revision) throw new RequestError(428, "Supply the identity revision in If-Match.");
  validateIdentity(input);
  return replaceJson(join(folder, `${id}-identity.json`), (original) => {
    if (etag(original) !== revision) throw new RequestError(412, "Profile information changed. Reload before saving.");
    const identity = JSON.parse(original);
    if (!isRecord(identity) || identity.identity_id !== id) throw new Error("Invalid identity document.");
    for (const [key, value] of Object.entries(input)) {
      if (value === null || value === "") delete identity[key];
      else identity[key] = value;
    }
    return identity;
  });
}

export async function deleteProfile(folder: string, id: string, revision: string | null) {
  if (!revision) throw new RequestError(428, "Supply the whole-profile revision in If-Match.");
  // Lock the same files as other writers before checking and removing the profile.
  const locks: Array<{ name: string, handle: Awaited<ReturnType<typeof open>> }> = [];
  let currentFolder = folder;
  try {
    for (const kind of ["identity", "properties", "relations", "test-context", "buddy", "buddy-archive", "missing-info", "input"]) {
      const name = `${id}-${kind}.json.lock`;
      const handle = await open(join(folder, name), "wx").catch((error: NodeJS.ErrnoException) => {
        if (error.code === "EEXIST") throw new RequestError(409, "A write is in progress. Reload before deleting.");
        throw error;
      });
      locks.push({ name, handle });
    }
    if ((await readProfile(folder, id)).profile_revision !== revision) {
      throw new RequestError(412, "Profile changed. Reload before deleting.");
    }
    // Remove it from discovery atomically; never recursively remove a user-supplied path.
    const removed = join(dirname(folder), `.deleted-${id}-${randomUUID()}`);
    await rename(folder, removed);
    currentFolder = removed;
    await rm(removed, { recursive: true, force: true });
  }
  finally {
    for (const lock of locks) {
      await lock.handle.close();
      await rm(join(currentFolder, lock.name), { force: true });
    }
  }
}

// Contacts are knowledge owned by this profile, never links to another private profile.
async function contactsRoot(folder: string) {
  const entries = await readdir(folder, { withFileTypes: true });
  const roots = entries.filter(e => e.name === "contacts" || e.name === "Contacts");
  if (roots.length > 1) throw new RequestError(409, "Both contacts and Contacts exist. Keep both directories and resolve the naming conflict before continuing.");
  if (roots.some(e => !e.isDirectory())) throw new RequestError(400, "Contacts must be a local directory.");
  return join(folder, roots[0]?.name || "contacts");
}

export async function verifyIdentityOwner(folder: string, ownerId: string) {
  resolveFixtureIdentityId(ownerId);
  if (resolve(folder) !== await resolveProfileFolder(ownerId, dirname(resolve(folder)))) throw new RequestError(404, "Profile not found.");
  const identity = JSON.parse(await readFile(join(folder, `${ownerId}-identity.json`), "utf8"));
  if (identity.identity_id !== ownerId) throw new RequestError(404, "Profile ownership does not match.");
}

export async function migrateContactsDirectory(folder: string, ownerId: string) {
  await withContactWrite(folder, ownerId, async () => {
    const current = await contactsRoot(folder);
    const target = join(folder, "contacts");
    if (current !== target) await rename(current, target);
    else await mkdir(target, { recursive: true });
  });
}

export async function resolveContactFolder(folder: string, contactId: string) {
  resolveContactId(contactId);
  const root = await contactsRoot(folder);
  const target = await resolveProfileFolder(contactId, root, contactIdPattern);
  for (const kind of ["identity", "properties"]) {
    if (!(await lstat(join(target, `${contactId}-${kind}.json`))).isFile()) throw new RequestError(400, "Contact files must be local files.");
  }
  return target;
}

export async function readContact(folder: string, ownerId: string, contactId: string): Promise<ContactSnapshot> {
  await verifyIdentityOwner(folder, ownerId);
  const target = await resolveContactFolder(folder, contactId);
  const [identity, properties] = await Promise.all(["identity", "properties"].map(kind => readFile(join(target, `${contactId}-${kind}.json`), "utf8")));
  const value = JSON.parse(identity);
  const parsed = parsePreferences(properties, contactId);
  if (value.identity_id !== contactId || value.owner_identity_id !== ownerId || (parsed as Record<string, unknown>).owner_identity_id !== ownerId) throw new RequestError(404, "Contact not found for this profile.");
  return { contact_id: contactId, owner_identity_id: ownerId, identity_revision: etag(identity), revision: etag(properties), identity: value as Identity, preferences: parsed.preferences as unknown as Preference[] };
}

export async function readContacts(folder: string, ownerId: string): Promise<ContactSnapshot[]> {
  await verifyIdentityOwner(folder, ownerId);
  const root = await contactsRoot(folder);
  const ids = await profileIds(root, contactIdPattern);
  return Promise.all(ids.map(id => readContact(folder, ownerId, id)));
}

export async function withContactWrite<T>(folder: string, ownerId: string, action: () => Promise<T>) {
  await verifyIdentityOwner(folder, ownerId);
  // Share the owner's identity lock with profile deletion, including contact approvals.
  let result!: T;
  await replaceJson(join(folder, `${ownerId}-identity.json`), async () => { result = await action(); });
  return result;
}

export const contactNameKey = (name: string) => name.trim().normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ");

// IDs stay stable after creation even if the display name is edited later.
export function contactIdFromName(name: string) {
  return name.normalize("NFKC").toLocaleLowerCase().trim().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 100) || "contact";
}

export function validateContactCreation(input: unknown): asserts input is import("./contracts.ts").ContactCreation {
  validateIdentity(input);
  if (Object.keys(input).some(key => !["name", "age", "gender", "location", "occupation", "summary"].includes(key))
    || typeof input.name !== "string" || !input.name.trim()
    || Object.values(input).some(value => value === null)) throw new RequestError(400, "Supply a contact name and supported personal information.");
}

export async function createContact(folder: string, ownerId: string, input: unknown, approval?: { proposal_id: string, approved_at: string }) {
  if (!isRecord(input)) throw new RequestError(400, "Supply contact information.");
  const requestedId = input.contact_id === undefined ? undefined : resolveContactId(input.contact_id, 400);
  validateIdentity(input.identity);
  if (typeof input.identity.name !== "string" || !input.identity.name.trim()) throw new RequestError(400, "Supply a contact name.");
  const fields = { ...Object.fromEntries(Object.entries(input.identity).filter(([, value]) => value !== null && value !== "")), name: input.identity.name.trim() };
  return withContactWrite(folder, ownerId, async () => {
    if (approval) {
      const contacts = await readContacts(folder, ownerId);
      const saved = contacts.find(c => c.identity.buddy_contact_creation?.proposal_id === approval.proposal_id);
      if (saved) return saved;
      if (contacts.some(c => contactNameKey(c.identity.name || "") === contactNameKey(fields.name))) {
        throw new RequestError(409, "A contact with this name already exists. Use Contacts to review it, or give this person a distinguishing name before saving.");
      }
    }
    const root = await contactsRoot(folder);
    await mkdir(root, { recursive: true });
    const occupied = new Set((await readdir(root)).map(name => name.normalize("NFKC").toLocaleLowerCase()));
    const base = contactIdFromName(fields.name);
    let contactId = requestedId ?? base;
    if (!requestedId) {
      for (let suffix = 2; occupied.has(contactId.normalize("NFKC").toLocaleLowerCase()); suffix++) contactId = `${base}-${suffix}`;
    }
    else if (occupied.has(contactId.normalize("NFKC").toLocaleLowerCase())) {
      throw new RequestError(409, "This contact ID already exists. Edit the existing contact.");
    }
    const identity = { ...fields, identity_id: contactId, owner_identity_id: ownerId,
      ...(approval ? { buddy_contact_creation: { ...approval, identity: input.identity } } : {}) };
    const temp = join(root, `.create-${randomUUID()}`);
    await mkdir(temp);
    try {
      const documents = { identity, properties: { identity_id: contactId, owner_identity_id: ownerId, preferences: [] } };
      for (const [kind, value] of Object.entries(documents)) await writeFile(join(temp, `${contactId}-${kind}.json`), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
      try { await rename(temp, join(root, contactId)); }
      catch (error) {
        if (["EEXIST", "ENOTEMPTY", "EPERM"].includes((error as NodeJS.ErrnoException).code || "")) throw new RequestError(409, "This contact ID already exists. Edit the existing contact.");
        throw error;
      }
    }
    finally { await rm(temp, { recursive: true, force: true }); }
    return readContact(folder, ownerId, contactId);
  });
}

export async function updateContact(folder: string, ownerId: string, contactId: string, revision: string | null, input: unknown) {
  return withContactWrite(folder, ownerId, async () => {
    await readContact(folder, ownerId, contactId);
    if (isRecord(input) && Object.hasOwn(input, "name") && (typeof input.name !== "string" || !input.name.trim())) throw new RequestError(400, "Supply a contact name.");
    await updateIdentity(await resolveContactFolder(folder, contactId), contactId, revision, input);
    return readContact(folder, ownerId, contactId);
  });
}

export async function commitContactUpdate(folder: string, ownerId: string, contactId: string, revision: string, proposalId: string, field: ContactField, value: unknown) {
  if (!["name", "age", "gender", "location", "occupation", "summary"].includes(field)) throw new RequestError(400, "Unsupported contact field.");
  validateIdentity({ [field]: value });
  if (field === "name" && (typeof value !== "string" || !value.trim())) throw new RequestError(400, "A contact name is required.");
  return withContactWrite(folder, ownerId, async () => {
    const contact = await readContact(folder, ownerId, contactId);
    const existing = contact.identity.buddy_contact_updates?.[proposalId];
    if (existing) return { contact_id: contactId, identity_revision: contact.identity_revision, approved_at: existing.approved_at };
    const target = await resolveContactFolder(folder, contactId);
    const approved_at = new Date().toISOString();
    const next = await replaceJson(join(target, `${contactId}-identity.json`), (original) => {
      if (etag(original) !== revision) throw new RequestError(412, "Contact information changed. Review the latest contact before approving.");
      const identity = JSON.parse(original) as Identity;
      if (value === null || value === "") delete identity[field];
      else Object.assign(identity, { [field]: value });
      (identity.buddy_contact_updates ??= {})[proposalId] = { field, value: value as string | number | null, approved_at };
      return identity;
    });
    return { contact_id: contactId, identity_revision: next, approved_at };
  });
}

export async function commitIdentityUpdate(folder: string, id: string, revision: string, proposalId: string, field: ContactField, value: unknown) {
  await verifyIdentityOwner(folder, id);
  if (!["name", "age", "gender", "location", "occupation", "summary"].includes(field)) throw new RequestError(400, "Unsupported identity field.");
  validateIdentity({ [field]: value });
  let approved_at = new Date().toISOString();
  const next = await replaceJson(join(folder, `${id}-identity.json`), (original) => {
    const identity = JSON.parse(original) as Identity;
    const receipt = identity.buddy_identity_updates?.[proposalId];
    if (receipt) { approved_at = receipt.approved_at; return undefined; }
    if (etag(original) !== revision) throw new RequestError(412, "Your profile changed. Review the latest information before approving.");
    if (value === null || value === "") delete identity[field];
    else Object.assign(identity, { [field]: value });
    (identity.buddy_identity_updates ??= {})[proposalId] = { field, value: value as string | number | null, approved_at };
    return identity;
  });
  return { identity_revision: next, approved_at };
}
