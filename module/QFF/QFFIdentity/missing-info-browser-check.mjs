import assert from "node:assert/strict";
import { openList } from "./buddy-browser-check.mjs";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Uses the browser suite's disposable Functions host, provider and repository.
export async function checkMissingInfo(page, backend, provider, root) {
  const id = "MISSING_TEST", q1 = randomUUID(), q2 = randomUUID();
  const api = async (suffix, body) => {
    const response = await fetch(`${backend}/api/v1${suffix}`, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json(); assert(response.ok, JSON.stringify(data)); return data;
  };
  await api("/profiles", { external_id: id, identity: { name: "Missing Info test" }, properties: { preferences: [] }, relations: { relations: [] } });
  const path = `/profiles/${id}`, file = join(root, id, `${id}-missing-info.json`);
  const url = new URL(page.url()); url.searchParams.set("profile", id);
  await page.goto(url.href);
  const nav = view => page.locator(`nav [data-view="${view}"]`);
  await nav("missing").click();
  await page.getByText("No questions to show.", { exact: true }).waitFor();
  assert.equal(await nav("recommendations").count(), 1);
  assert.equal(await page.locator('[data-buddy-view="review"]').count(), 0);
  const groups = [{ title: "INTERNAL GROUP", question_ids: [q1, q2], summary_questions: [
    { question: "Which animals do you enjoy spending time with?", question_ids: [q1] },
    { question: "Would you want to work with animals?", question_ids: [q2] },
  ] }];
  provider.replies.push(input => {
    assert.deepEqual(input, { owner_identity_id: id, original_question: "RAW QUEST ANIMALS" });
    return { question: groups[0].summary_questions[0].question };
  });
  const submitted = await api(`${path}/missing-info`, { question_id: q1, question: "RAW QUEST ANIMALS" });
  assert.equal(submitted.rewrite.status, "ready");
  const afterFirst = provider.requests.length;
  await api(`${path}/missing-info`, { question_id: q1, question: "RAW QUEST ANIMALS" });
  assert.equal(provider.requests.length, afterFirst, "Duplicate ingestion does not invoke Buddy again");
  provider.replies.push(() => ({ question: groups[0].summary_questions[1].question }));
  await api(`${path}/missing-info`, { question_id: q2, question: "RAW QUEST WORK" });
  assert.equal((await api(`${path}/missing-info/questions`)).total, 2, "Ingestion automatically prepares visible questions");
  const calls = provider.requests.length;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  const animal = page.locator('[role="gridcell"][col-id="question"]').filter({ hasText: "Which animals" });
  await animal.waitFor();
  assert.equal(provider.requests.length, calls, "Grid refresh makes no AI call");
  assert.doesNotMatch(await page.locator("#content").innerText(), /RAW QUEST|INTERNAL GROUP|Not grouped|Edit My Profile|Review with Buddy/);
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("Search questions", { exact: true }).fill("work");
  await page.waitForFunction(() => document.querySelectorAll('[role="gridcell"][col-id="question"]').length === 1 && document.querySelector('[role="gridcell"][col-id="question"]').textContent.includes("work"));
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await animal.waitFor();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight + 1), false, `Missing Info fits ${width}px`);
    assert(await page.locator(".missing-grid").evaluate(el => el.clientHeight > 300), "Grid retains usable height");
  }
  await page.screenshot({ path: "/tmp/qff-missing-info-mobile.png" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await animal.click();
  const details = page.getByRole("region", { name: "Question details", exact: true });
  await details.getByText("Which animals do you enjoy spending time with?", { exact: true }).waitFor();
  assert.match(await details.innerText(), /Priority.*1.*Request count.*1/s);
  await details.screenshot({ path: "/tmp/qff-missing-info-details.png" });
  provider.replies.push(input => {
    assert.equal(input.owner_identity_id, id); assert.equal(input.missing_info.may_ask, true);
    assert.equal(input.missing_info.groups[0].selected, true);
    assert.doesNotMatch(JSON.stringify(input.missing_info), /RAW QUEST|INTERNAL GROUP/);
    return { reply: "Which animals do you enjoy spending time with?", suggestions: [], missing_info_question_ids: [q1] };
  });
  await nav("recommendations").click();
  await page.locator("#page-actions [data-buddy=refresh]").waitFor();
  assert.equal(await page.locator(".question-recommendation").count(), 0);
  assert.equal(await page.locator(".recommendation-count").isVisible(), false);
  await nav("missing").click();
  await animal.click();
  await page.getByRole("button", { name: "Discuss with Buddy", exact: true }).click();
  await page.locator(".buddy-reply").getByText("Which animals do you enjoy spending time with?", { exact: true }).waitFor();
  const memory = await api(`${path}/buddy/memory`);
  assert.equal(memory.memory.conversations.length, 1); assert.equal(memory.memory.conversations[0].purpose, "missing_info");
  provider.replies.push(() => ({ reply: "Review this before saving. Working with animals is still a separate question.", suggestions: [{ category: "like", keyword: "Dogs", definition: "I love dogs.", evidence: "I love dogs.", reason: "Your stated preference.", affinity: 0.5, context: "" }] }));
  await page.getByRole("textbox", { name: "Message Buddy", exact: true }).fill("I love dogs.");
  await page.locator('#buddy-compose [type="submit"]').click();
  await page.getByText("Review this before saving. Working with animals is still a separate question.", { exact: true }).waitFor();
  assert.equal((await api(path)).profile.properties.preferences.length, 0);
  provider.replies.push(input => {
    const source = Object.keys(input.confirmed_facts).find(key => key.startsWith("preference."));
    return { groups, resolutions: [{ question_id: q1, evidence: [{ source, quote: "I love dogs." }] }] };
  });
  await nav("recommendations").click();
  assert.equal(await page.locator(".buddy-tabs").count(), 0, "Recommendations is independent of Buddy tabs");
  await page.getByRole("button", { name: "Approve & save", exact: true }).click();
  await page.getByText('Saved “Dogs” to your preferences.', { exact: true }).waitFor();
  await nav("missing").click();
  await page.locator('[role="gridcell"][col-id="question"]').filter({ hasText: "work" }).waitFor();
  assert.equal(await animal.count(), 0);
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("radio", { name: "Answered", exact: true }).check();
  await animal.waitFor();
  await page.reload();
  await nav("missing").click();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("radio", { name: "Answered", exact: true }).check();
  await animal.waitFor();
  const saved = JSON.parse(await readFile(file, "utf8"));
  assert.equal(saved.questions[0].status, "resolved"); assert.equal(saved.questions[1].status, "open");
  assert.equal(saved.buddy_questions.length, 2);
  provider.replies.push(input => {
    assert.equal(input.missing_info.groups[0].status, "resolved"); assert.equal(input.missing_info.groups[0].selected, true);
    return { reply: "What would you like to correct about your animal preferences?", suggestions: [] };
  });
  await animal.dblclick();
  await page.getByText("What would you like to correct about your animal preferences?", { exact: true }).waitFor();
  assert.equal((await api(`${path}/buddy/memory`)).memory.conversations.length, 2);
  await openList(page);
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  provider.replies.push(input => {
    assert.equal(input.missing_info.may_ask, false);
    assert(input.missing_info.groups.every(g => g.status === "open" && !g.selected));
    return { reply: "Hello!", suggestions: [] };
  });
  await page.getByRole("textbox", { name: "Message Buddy", exact: true }).fill("Hello");
  await page.locator('#buddy-compose [type="submit"]').click();
  await page.getByText("Hello!", { exact: true }).waitFor();
  // Exercise real paging with synthetic generated rows, without extra AI calls.
  for (let n = 0; n < 60; n++) {
    const question_id = randomUUID(), now = new Date().toISOString();
    saved.questions.push({ question_id, question: `PRIVATE ${n}`, first_seen_at: now, updated_at: now, status: "open" });
    saved.buddy_questions.push({ id: n.toString(16).padStart(24, "0"), question: `Generated question ${n}?`, source_ids: [question_id], created_at: now });
  }
  await writeFile(file, JSON.stringify(saved));
  const beforePaging = provider.requests.length;
  await nav("missing").click();
  await page.getByLabel("Next Page", { exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.ag-paging-row-summary-panel')?.textContent.includes("51"));
  assert.equal(provider.requests.length, beforePaging);
  await page.screenshot({ path: "/tmp/qff-missing-info-desktop.png" });
  await page.route("**/missing-info/questions?*", route => route.fulfill({ status: 503, json: { error: "Test queue unavailable" } }));
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Test queue unavailable" }).waitFor();
  await page.unroute("**/missing-info/questions?*");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Test queue unavailable" }).waitFor({ state: "hidden" });
  await page.locator('[role="gridcell"][col-id="question"]').filter({ hasText: "Generated question" }).first().waitFor();
  const retryId = randomUUID();
  provider.replies.push(() => ({ error: true }));
  const failed = await api(`${path}/missing-info`, { question_id: retryId, question: "A new failed request" });
  assert.equal(failed.rewrite.status, "failed");
  assert(failed.data.questions.some(q => q.question_id === retryId));
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.locator(".missing-preparation").getByText("Discuss with Buddy to retry.", { exact: false }).waitFor();
  provider.replies.push(input => {
    assert.equal(input.original_question, "A new failed request");
    return { question: "What would you like to share next?" };
  });
  provider.replies.push(input => {
    assert.equal(input.missing_info.may_ask, true);
    return { reply: "What would you like to share next?", suggestions: [] };
  });
  await page.getByRole("button", { name: "Discuss with Buddy", exact: true }).click();
  await page.getByText("What would you like to share next?", { exact: true }).waitFor();
  assert.equal((await api(`${path}/missing-info/questions`)).preparation.pending, 0);
  console.log("PASS: automatic API rewrite, duplicate suppression, right details, retry after provider failure; Missing Info AG Grid, right filters, paging, refresh without AI, dedicated/revisit chat, explicit approval, reload, normal chat isolation, error recovery and mobile layout.");
}
