/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import assert from "node:assert/strict";

export async function checkContacts(page, backend, provider) {
  const owner = "CONTACT_OWNER", other = "CONTACT_OTHER";
  const profile = id => `${backend}/api/v1/profiles/${id}`;
  for (const id of [owner, other]) {
    const response = await fetch(`${backend}/api/v1/profiles`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ external_id: id, identity: { name: id, summary: `Private ${id}` }, properties: { preferences: [] }, relations: { relations: [] } }) });
    assert.equal(response.status, 201);
  }
  const origin = new URL(page.url()).origin;
  await page.goto(`${origin}/?profile=${owner}`);
  await page.getByRole("button", { name: "Contacts", exact: true }).click();
  await page.getByRole("button", { name: "Add contact", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Alex");
  await page.getByLabel("Contact ID (optional)").fill(other);
  await page.getByLabel("Age", { exact: true }).fill("28");
  await page.getByLabel("Location", { exact: true }).fill("Brisbane");
  await page.getByLabel("Notes", { exact: true }).fill("Enjoys taking photos and graphic design.");
  await page.getByRole("button", { name: "Add detail", exact: true }).click();
  await page.getByLabel("Label", { exact: true }).fill("Pets");
  await page.getByLabel("Information", { exact: true }).fill("One cat");
  await page.getByRole("button", { name: "Save contact", exact: true }).click();
  await page.getByText("Contact saved.", { exact: true }).waitFor();
  const contactUrl = `${profile(owner)}/contacts/${other}`;
  const contact = async () => (await (await fetch(contactUrl)).json());
  const privateBefore = await (await fetch(profile(other))).json();
  assert.equal((await contact()).identity.age, 28);
  await page.reload();
  await page.getByRole("button", { name: "Contacts", exact: true }).click();
  await page.locator(`[data-contact="${other}"]`).click();
  assert.equal(await page.getByLabel("Notes", { exact: true }).inputValue(), "Enjoys taking photos and graphic design.");
  await page.getByLabel("Location", { exact: true }).fill("Sydney");
  const beforeConcurrent = await contact();
  await fetch(contactUrl, { method: "PATCH", headers: { "Content-Type": "application/json", "If-Match": beforeConcurrent.identity_revision }, body: JSON.stringify({ occupation: "Designer" }) });
  await page.getByRole("button", { name: "Save contact", exact: true }).click();
  await page.getByText("Profile information changed.", { exact: false }).waitFor();
  assert.equal(await page.getByLabel("Location", { exact: true }).inputValue(), "Sydney", "Failed save preserves draft");
  await page.getByRole("button", { name: "Reload latest & keep draft" }).click();
  await page.getByText("Latest contacts loaded.", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Save contact", exact: true }).click();
  await page.getByText("Contact saved.", { exact: true }).waitFor();
  assert.equal((await contact()).identity.location, "Sydney");
  assert.equal((await contact()).identity.occupation, "Designer", "Reload preserves concurrent edits to unchanged fields");
  for (const width of [1366, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight + 1), false, `Contacts fits at ${width}px`);
    if (process.env.QFF_EDITOR_SCREENSHOT) await page.screenshot({ path: process.env.QFF_EDITOR_SCREENSHOT.replace(/\.png$/, `-contacts-${width}.png`) });
  }
  await page.setViewportSize({ width: 1366, height: 844 });
  await page.getByRole("button", { name: "AI Buddy", exact: true }).click();
  assert.equal(await page.locator('[data-buddy-view="archive"]').count(), 0, "Archive has its own main navigation section");
  provider.replies.push(input => {
    assert.equal(input.contacts[0].contact_id, other);
    assert.equal(input.contacts[0].location, "Sydney");
    assert.doesNotMatch(JSON.stringify(input), /Private CONTACT_OTHER/);
    return { reply: "I can suggest saving that for Alex.", suggestions: [{ category: "like", keyword: "Photography", definition: "Enjoys photography.", evidence: "Alex likes photography", reason: "An explicit contact interest.", affinity: 0.5, context: "", source_preference_id: null, target_contact_id: other }] };
  });
  await page.getByRole("textbox", { name: "Message Buddy", exact: true }).fill("Alex likes photography");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("I can suggest saving that for Alex.", { exact: true }).waitFor();
  await page.locator('nav button[data-view="recommendations"]').click();
  await page.locator(".buddy-proposal").getByText("Contact: Alex", { exact: true }).waitFor();
  await page.locator(".buddy-proposal").getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByText("Recommendation archived.", { exact: false }).waitFor();
  await page.locator('nav button[data-view="archive"]').click();
  const row = page.locator(".buddy-archive-table tbody tr").filter({ hasText: "Photography" });
  await row.waitFor();
  assert.match(await row.innerText(), /Contact: Alex/);
  await page.route("**/buddy/proposals/*/restore", route => route.fulfill({ status: 503, json: { error: "Test restore unavailable" } }));
  await row.getByRole("button", { name: "Restore Photography" }).click();
  await page.getByText("Test restore unavailable", { exact: false }).waitFor();
  assert.equal(await row.count(), 1, "Failed restore leaves the archive row visible");
  await page.unroute("**/buddy/proposals/*/restore");
  for (const width of [1366, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight + 1), false, `Archive fits at ${width}px`);
    if (process.env.QFF_EDITOR_SCREENSHOT) await page.screenshot({ path: process.env.QFF_EDITOR_SCREENSHOT.replace(/\.png$/, `-archive-${width}.png`) });
  }
  await page.setViewportSize({ width: 1366, height: 844 });
  await row.getByRole("button", { name: "Restore Photography" }).click();
  await page.getByText("Restored to Recommendations", { exact: false }).waitFor();
  assert.equal((await contact()).preferences.length, 0);
  await page.reload();
  await page.locator('nav button[data-view="buddy"]').click();
  await page.locator('nav button[data-view="recommendations"]').click();
  await page.locator(".buddy-proposal").getByRole("button", { name: "Approve & save", exact: true }).click();
  await page.getByText('Saved “Photography” to Alex in Contacts.', { exact: true }).waitFor();
  assert.equal((await contact()).preferences.length, 1);
  const ownerProfile = await (await fetch(profile(owner))).json();
  assert.equal(ownerProfile.profile.properties.preferences.length, 0);
  assert.deepEqual((await (await fetch(profile(other))).json()).profile, privateBefore.profile);
  await page.locator('nav button[data-view="buddy"]').click();
  await page.locator('[data-buddy-view="chat"]').click();
  provider.replies.push(input => {
    assert.equal(input.context_version, 2); assert.equal(input.coverage.truncated, false);
    return { reply: "Review Alex's new location.", suggestions: [], contact_updates: [{ target_contact_id: other, field: "location", value: "Melbourne", evidence: "Alex moved to Melbourne.", reason: "You stated a new location." }] };
  });
  await page.getByRole("textbox", { name: "Message Buddy", exact: true }).fill("Alex moved to Melbourne.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Review Alex's new location.", { exact: true }).waitFor();
  await page.locator('nav button[data-view="recommendations"]').click();
  await page.getByLabel("New location").waitFor();
  assert.equal((await contact()).identity.location, "Sydney", "Contact facts still require approval");
  await page.locator(".buddy-proposal").getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByText("Recommendation archived.", { exact: false }).waitFor();
  await page.locator('nav button[data-view="archive"]').click();
  await page.getByLabel("Category", { exact: true }).selectOption("contact");
  await page.getByRole("button", { name: "Restore location for Alex", exact: true }).click();
  await page.getByText("Restored to Recommendations", { exact: false }).waitFor();
  await page.locator('nav button[data-view="buddy"]').click();
  await page.locator('nav button[data-view="recommendations"]').click();
  await page.getByLabel("New location").fill("Melbourne CBD");
  if (process.env.QFF_EDITOR_SCREENSHOT) await page.screenshot({ path: process.env.QFF_EDITOR_SCREENSHOT.replace(/\.png$/, "-contact-update.png") });
  await page.locator(".buddy-proposal").getByRole("button", { name: "Approve & save", exact: true }).click();
  await page.getByText('Saved “location for Alex” to Alex in Contacts.', { exact: true }).waitFor();
  assert.equal((await contact()).identity.location, "Melbourne CBD");
  assert.equal((await contact()).identity.occupation, "Designer");
  assert.deepEqual((await (await fetch(profile(other))).json()).profile, privateBefore.profile);
  await page.locator('nav button[data-view="buddy"]').click();
  await page.locator('[data-buddy-view="chat"]').click();
  provider.replies.push(input => {
    assert.equal(input.contacts.find(c => c.contact_id === other).location, "Melbourne CBD");
    assert(input.messages.some(m => m.content === "Alex moved to Melbourne."));
    return { reply: "Your contact notes now say Melbourne CBD.", suggestions: [], contact_updates: [] };
  });
  await page.getByRole("textbox", { name: "Message Buddy", exact: true }).fill("Where does she live now?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Your contact notes now say Melbourne CBD.", { exact: true }).waitFor();
  // New people remain proposals until an explicit, editable approval.
  const ownerContacts = async () => (await (await fetch(`${profile(owner)}/contacts`)).json()).contacts;
  const beforeNewContact = (await ownerContacts()).length;
  provider.replies.push(() => ({ reply: "Save Josh as a new contact?", suggestions: [], contact_creates: [{ identity: { name: "Josh", location: "Brisbane", summary: "My friend" }, evidence: "Josh is my friend and lives in Brisbane.", reason: "You introduced Josh." }] }));
  await page.getByRole("textbox", { name: "Message Buddy", exact: true }).fill("Josh is my friend and lives in Brisbane.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Save Josh as a new contact?", { exact: true }).waitFor();
  assert.equal((await ownerContacts()).length, beforeNewContact);
  await page.locator('nav button[data-view="recommendations"]').click();
  const creation = page.locator(".buddy-proposal").filter({ hasText: "New contact" });
  await creation.getByRole("heading", { name: "Add Josh to Contacts", exact: true }).waitFor();
  await creation.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByText("Recommendation archived.", { exact: false }).waitFor();
  await page.reload();
  await page.locator('nav button[data-view="archive"]').click();
  const creationRow = page.locator(".buddy-archive-table tbody tr").filter({ hasText: "Add Josh to Contacts" });
  await creationRow.waitFor();
  assert.match(await creationRow.innerText(), /Brisbane/);
  await creationRow.getByRole("button", { name: "Restore Add Josh to Contacts", exact: true }).click();
  await page.getByText("Restored to Recommendations", { exact: false }).waitFor();
  await page.locator('nav button[data-view="buddy"]').click();
  await page.locator('nav button[data-view="recommendations"]').click();
  await creation.getByLabel("Name", { exact: true }).fill("Joshua");
  await creation.getByLabel("Location", { exact: true }).fill("Brisbane CBD");
  await creation.getByRole("button", { name: "Review latest", exact: true }).click();
  await page.getByText("Latest profile loaded.", { exact: false }).waitFor();
  assert.equal(await creation.getByLabel("Name", { exact: true }).inputValue(), "Joshua", "Review keeps the edited contact draft");
  await page.route("**/buddy/approvals", route => route.fulfill({ status: 503, json: { error: "Test contact save unavailable" } }));
  await creation.getByRole("button", { name: "Approve & save", exact: true }).click();
  await creation.getByText("Test contact save unavailable", { exact: true }).waitFor();
  assert.equal((await ownerContacts()).length, beforeNewContact);
  assert.equal(await creation.getByLabel("Location", { exact: true }).inputValue(), "Brisbane CBD");
  await page.unroute("**/buddy/approvals");
  for (const width of [1366, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `New contact review fits at ${width}px`);
    await creation.getByRole("button", { name: "Approve & save", exact: true }).scrollIntoViewIfNeeded();
    assert.equal(await creation.getByRole("button", { name: "Approve & save", exact: true }).isVisible(), true);
    if (process.env.QFF_EDITOR_SCREENSHOT) await page.screenshot({ path: process.env.QFF_EDITOR_SCREENSHOT.replace(/\.png$/, `-contact-create-${width}.png`) });
  }
  await page.setViewportSize({ width: 1366, height: 844 });
  await creation.getByRole("button", { name: "Approve & save", exact: true }).click();
  await page.getByText('Saved “Add Joshua to Contacts” to Joshua in Contacts.', { exact: true }).waitFor();
  const newContacts = await ownerContacts();
  assert.equal(newContacts.length, beforeNewContact + 1);
  const josh = newContacts.find(c => c.identity.name === "Joshua");
  assert.equal(josh.contact_id, "joshua", "Approved name becomes the readable folder ID");
  assert.equal(josh.identity.location, "Brisbane CBD"); assert.equal(josh.identity.summary, "My friend");
  await page.reload();
  await page.getByRole("button", { name: "Contacts", exact: true }).click();
  await page.locator(`[data-contact="${josh.contact_id}"]`).click();
  assert.equal(await page.getByLabel("Location", { exact: true }).inputValue(), "Brisbane CBD");
  await page.locator('nav button[data-view="buddy"]').click();
  await page.locator('nav button[data-view="buddy"]').click();
  await page.locator('[data-buddy-view="chat"]').click();
  provider.replies.push(input => {
    assert.equal(input.contacts.find(c => c.contact_id === josh.contact_id).location, "Brisbane CBD");
    return { reply: "Joshua's contact says Brisbane CBD.", suggestions: [], contact_creates: [] };
  });
  await page.getByRole("textbox", { name: "Message Buddy", exact: true }).fill("Where does Joshua live?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Joshua's contact says Brisbane CBD.", { exact: true }).waitFor();
  await page.goto(`${origin}/?profile=${other}`);
  await page.getByRole("button", { name: "Contacts", exact: true }).click();
  await page.getByText("No contacts yet.", { exact: false }).waitFor();
  await page.locator('nav button[data-view="archive"]').click();
  await page.getByRole("heading", { name: "No archived recommendations" }).waitFor();
}
