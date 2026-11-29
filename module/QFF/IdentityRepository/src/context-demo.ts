/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
// Reproducible synthetic demonstration. Never uses the real identity root or a paid provider.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFixtureProfile, createContact, readContact } from "./repository.ts";
import { BuddyService } from "./buddy.ts";

const root = await mkdtemp(join(tmpdir(), "qff-context-demo-"));
const save = (name: string, value: unknown) => writeFile(join(root, name), JSON.stringify(value, null, 2) + "\n");
for (const id of ["DM", "ET"]) await createFixtureProfile({ external_id: id,
  identity: { name: `${id} (synthetic)`, location: id === "ET" ? "Canberra — authoritative private profile" : "Brisbane" },
  properties: { preferences: [] }, relations: { relations: [] } }, root);
const dm = join(root, "DM"), et = join(root, "ET");
await createContact(dm, "DM", { contact_id: "ET", identity: { name: "Elliot (synthetic)", age: 28, location: "Brisbane", summary: "Interested in photography and design." } });
await createContact(dm, "DM", { contact_id: "MR", identity: { name: "Robin (synthetic)", summary: "Enjoys walking." } });
await createContact(et, "ET", { contact_id: "DM", identity: { name: "Morgan (synthetic)", summary: "ET's own notes about DM." } });
const unknown = await createContact(dm, "DM", { identity: { name: "New acquaintance (synthetic)" } });
const before = await readFile(join(et, "ET-identity.json"), "utf8");
const contactBefore = await readContact(dm, "DM", "ET");
const buddy = new BuddyService();
const first = await buddy.chat(dm, "DM", { request_id: randomUUID(), message: "ET moved to Sydney." }, {
  async complete(_system, input: any) {
    await save("context-before.json", input);
    assert.equal(input.contacts.find((c: any) => c.contact_id === "ET").location, "Brisbane");
    assert.doesNotMatch(JSON.stringify(input), /authoritative private profile|ET's own notes/);
    return { reply: "Review the location update for your ET contact.", suggestions: [], contact_updates: [{ target_contact_id: "ET", field: "location", value: "Sydney", evidence: "ET moved to Sydney.", reason: "You explicitly stated the change." }] };
  },
});
assert.equal(first.error, undefined);
const proposal = first.proposals[0]; assert(proposal.proposal_type === "contact_update");
assert.equal((await readContact(dm, "DM", "ET")).identity.location, "Brisbane");
await buddy.approve(dm, "DM", { proposal_id: proposal.proposal_id, revision: proposal.revision, confirmed: true });
const second = await buddy.chat(dm, "DM", { request_id: randomUUID(), conversation_id: first.conversation_id, message: "Where does she live now?" }, {
  async complete(_system, input: any) {
    await save("context-after.json", input);
    assert.equal(input.contacts.find((c: any) => c.contact_id === "ET").location, "Sydney");
    assert.equal(input.coverage.truncated, false);
    return { reply: "Your contact notes now say Sydney.", suggestions: [], contact_updates: [] };
  },
});
assert.equal(second.error, undefined);
assert.equal(await readFile(join(et, "ET-identity.json"), "utf8"), before);
const report = { synthetic: true, provider: "controlled local test provider; no network/model call", root,
  structure: ["DM/contacts/ET/", "DM/contacts/MR/", `DM/contacts/${unknown.contact_id}/`, "ET/contacts/DM/"],
  contact_before: contactBefore.identity, contact_after: (await readContact(dm, "DM", "ET")).identity,
  approval_required: true, latest_context_verified: true, other_authoritative_identity_unchanged: true,
  context_snapshots: ["context-before.json", "context-after.json"] };
await save("demonstration.json", report);
console.log(JSON.stringify({ result: "PASS", directory: root, report: join(root, "demonstration.json"), other_authoritative_identity_unchanged: true }, null, 2));
