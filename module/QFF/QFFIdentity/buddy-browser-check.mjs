/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
// Called by browser-check.mjs against its disposable repository only.
import assert from "node:assert/strict";
import { createServer } from "node:http";

/** Shows the Buddy History panel: a column on wide screens, a drawer on narrow ones. */
export async function openList(page) {
  const newChat = page.locator('.buddy-list [data-buddy="new"]').first();
  if (!(await newChat.isVisible())) await page.locator('[data-buddy="panel"]').click();
  await page.locator('.buddy-list [data-buddy="new"]:enabled').first().waitFor();
}
/** Opens the most recent saved chat, or a new one when none exists. */
export async function openChat(page) {
  await openList(page);
  const saved = page.locator('.buddy-list [data-open-conversation][data-mode="chat"]').first();
  await (await saved.count() ? saved : page.locator('.buddy-list [data-buddy="new"][data-mode="chat"]')).click();
}
/** Opens the feedback menu of the latest Buddy reply. */
async function improve(page) {
  await page.getByRole("button", { name: "Improve this reply", exact: true }).last().click();
}

export async function startBuddyProvider() {
  const replies = [], requests = [], toolCalls = [];
  const server = createServer(async (req, res) => {
    try {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      const input = JSON.parse(body.messages[1].content);
      if (body.tools) {
        const names = body.tools.map(t => t.function.name);
        assert(names.includes('read_preferences') && names.every(n => ['read_preferences', 'read_profile', 'read_observations'].includes(n)));
        if (body.messages.at(-1).role !== 'tool') {
          assert.equal(input.sources, undefined);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null,
            tool_calls: names.map((name, i) => ({ id: `browser-read-${i}`, type: 'function', function: { name,
              arguments: JSON.stringify(name === 'read_profile' ? { fields: input.profile_details_included ? ['name', 'summary', 'occupation', 'location', 'age', 'gender', 'details'] : ['name'], limit: 100 } : { limit: 100 }) } })) } }] }));
          return;
        }
        input.sources = [];
        for (const message of body.messages.filter(m => m.role === 'tool')) {
          const result = JSON.parse(message.content);
          assert(Array.isArray(result.items));
          for (const item of result.items) {
            const base = { id: item.source_id, text: item.evidence_text };
            if ('preference_id' in item) input.sources.push({ ...base, kind: 'preference', ...(item.kind === 'interest' ? { research_kind: 'interest' } : item.want_type ? { research_kind: item.want_type } : {}) });
            else if ('input_id' in item) input.sources.push({ ...base, kind: 'observation', source_identity_id: item.source_identity_id, source_type: item.source_type, created_at: item.created_at, status: item.status, ...(item.confidence === undefined ? {} : { confidence: item.confidence }) });
            else input.sources.push({ ...base, kind: 'identity' });
          }
        }
        toolCalls.push('read_preferences');
      }
      requests.push(input);
      assert.equal(req.url, "/v1/chat/completions");
      const next = replies.shift();
      if (!next) { res.writeHead(500); res.end("No queued test response"); return; }
      const output = await next(input);
      if (output.error) { res.writeHead(503); res.end("Private upstream failure"); return; }
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100, prompt_tokens_details: { cached_tokens: 250 } }, choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(output) } }] }));
    } catch { res.writeHead(500); res.end("Test provider failed"); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return { replies, requests, toolCalls, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise(resolve => server.close(resolve)) };
}

export async function checkBuddy(page, backend, provider) {
  await page.getByLabel("Your name", { exact: true }).fill("Buddy browser check");
  await page.getByRole("button", { name: "Create my profile" }).click();
  await page.getByText("Your profile is ready.", { exact: false }).waitFor();
  const id = new URL(page.url()).searchParams.get("profile");
  const snapshot = async () => (await (await fetch(`${backend}/api/v1/profiles/${id}`)).json());
  const memory = async () => (await (await fetch(`${backend}/api/v1/profiles/${id}/buddy/memory`)).json());
  const checkBadge = async () => {
    const count = (await memory()).memory.proposals.filter(p => p.status === "pending").length;
    await page.waitForFunction(count => {
      const badge = document.querySelector(".recommendation-count");
      return badge && badge.hidden === (count === 0) && (!count || badge.textContent === (count > 99 ? "99+" : String(count)));
    }, count);
  };
  const tab = view => ({ click: async () => {
    await page.locator(`nav button[data-view="${view === "archive" ? "archive" : view === "review" ? "recommendations" : "buddy"}"]`).click();
    if (!["archive", "review"].includes(view)) {
      await openList(page);
      await page.locator(`.buddy-tabs [data-buddy-view="${view}"]`).click();
    }
  } });
  const proposal = title => page.locator(".buddy-proposal").filter({ has: page.getByRole("textbox", { name: "Title", exact: true }).and(page.locator(`input[value="${title}"]`)) });
  await page.getByRole("button", { name: "AI Buddy", exact: true }).click();
  await page.getByRole("button", { name: "Send", exact: true }).waitFor();
  assert.equal(provider.requests.length, 0, "Opening Buddy makes no model call");
  assert.equal((await memory()).memory.conversations.length, 0);
  await checkBadge();
  const send = async (message, response) => {
    provider.replies.push(response);
    await page.getByRole("textbox", { name: "Message Buddy", exact: true }).fill(message);
    await page.locator('#buddy-compose [type="submit"]').click();
  };
  const goal = { category: "goal", keyword: "Financial independence", definition: "I want to build wealth and become financially independent.", evidence: "I want to become wealthy", reason: "This is an outcome you want to achieve.", affinity: 0.6, context: "", source_preference_id: null };
  await send("I want to become wealthy", () => ({ reply: "What would wealth let you do?", suggestions: [goal] }));
  await page.getByText("What would wealth let you do?", { exact: true }).waitFor();
  await checkBadge();
  assert.equal((await snapshot()).profile.properties.preferences.length, 0);
  // Screen readers receive the reply before the animated text and its extra button finish.
  await page.locator("[data-buddy-reveal]").waitFor({ state: "detached" });
  const usagePanel = page.getByRole("dialog", { name: "AI usage", exact: true });
  const usageButton = page.getByRole("button", { name: "AI usage", exact: true });
  const chatLayout = () => page.evaluate(() => {
    const composer = document.querySelector("#buddy-compose").getBoundingClientRect();
    const transcript = document.querySelector(".buddy-messages");
    return { composerY: composer.y, composerHeight: composer.height, transcriptHeight: transcript.clientHeight, scrollTop: transcript.scrollTop };
  });
  for (const viewport of [{ width: 1440, height: 1050 }, { width: 375, height: 812 }, { width: 320, height: 740 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    // Let resize observers finish following the transcript before measuring modal effects.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await usageButton.focus();
    const before = await chatLayout();
    await page.keyboard.press("Enter");
    await usagePanel.getByText("Input tokens", { exact: true }).waitFor();
    assert.deepEqual(await chatLayout(), before, "Opening usage never moves the composer or transcript");
    assert.equal(await usagePanel.locator("dd").allTextContents().then(values => values.join(",")), "1,000,100,1,100");
    const bounds = await usagePanel.boundingBox();
    assert(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width + 1 && bounds.y + bounds.height <= viewport.height + 1);
    await page.getByRole("button", { name: "Close AI usage" }).focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.locator(".buddy-usage-body").evaluate(el => el === document.activeElement), true);
    await page.keyboard.press("Tab");
    assert.equal(await page.getByRole("button", { name: "Close AI usage" }).evaluate(el => el === document.activeElement), true);
    if (viewport.width === 1440 && process.env.QFF_EDITOR_SCREENSHOT) await page.screenshot({ path: process.env.QFF_EDITOR_SCREENSHOT.replace(/\.png$/, "-buddy-usage.png") });
    await page.keyboard.press("Escape");
    assert.equal(await usageButton.evaluate(el => el === document.activeElement), true, "Closing restores focus to the usage button");
    assert.deepEqual(await chatLayout(), before, "Closing usage preserves the chat layout");
  }
  assert.equal((await memory()).memory.conversations[0].turns[0].usage[0].tokens.total_tokens, 1100);
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.reload();
  await page.locator('nav [data-view="preferences"]').click();
  await page.getByRole("heading", { name: "My preferences", exact: true }).waitFor();
  await checkBadge();
  await page.getByRole("button", { name: "AI Buddy", exact: true }).click();
  await page.getByText("What would wealth let you do?", { exact: true }).waitFor();
  await checkBadge();
  assert.equal(provider.requests.length, 1, "Reloading saved history makes no model call");
  await usageButton.click();
  assert.equal(await usagePanel.locator("dd").allTextContents().then(values => values.join(",")), "1,000,100,1,100");
  await page.getByRole("button", { name: "Close AI usage" }).click();
  await tab("review").click();
  const card = proposal("Financial independence");
  assert.equal(await card.getByLabel("Category").inputValue(), "goal");
  await card.getByLabel("Description").fill("I want financial independence so I can choose how I spend my time.");
  await card.getByRole("button", { name: "Approve & save", exact: true }).click();
  await page.getByText('Saved “Financial independence” to your preferences.', { exact: true }).waitFor();
  await checkBadge();
  let saved = (await snapshot()).profile.properties.preferences;
  assert.equal(saved.length, 1); assert.equal(saved[0].want_type, "goal");
  await page.getByRole("button", { name: "Preferences", exact: true }).click();
  assert.equal(await page.locator(".preference-row .category").innerText(), "Goal");
  await page.getByRole("button", { name: "AI Buddy", exact: true }).click();
  await tab("chat").click();
  await send("I want to become wealthy", input => {
    assert.equal(input.profile.preferences.length, 1); assert.equal(input.messages.length, 3);
    return { reply: "We already have that goal saved. What is your next step?", suggestions: [{ ...goal, definition: saved[0].definition }] };
  });
  await page.getByText("We already have that goal saved. What is your next step?", { exact: true }).waitFor();
  assert.equal((await memory()).memory.proposals.filter(p => p.status === "pending").length, 0);

  await tab("diary").click();
  await page.getByLabel("Entry date", { exact: true }).fill("2026-11-23");
  const diaryText = "Today I walked beside the river and loved how quiet it was.";
  const quiet = { ...goal, category: "like", keyword: "Quiet riverside walks", definition: "I enjoy quiet walks beside the river.", evidence: "loved how quiet it was", reason: "Your diary describes enjoying the quiet on your walk." };
  await send(diaryText, input => {
    assert.equal(input.mode, "diary"); assert.equal(input.diary_date, "2026-11-23"); assert.equal(input.diary_focus, "today");
    assert(input.memories.some(m => m.content === "I want to become wealthy"));
    return { reply: "That sounds like a peaceful moment. What did you enjoy most?", suggestions: [quiet] };
  });
  await page.getByText("That sounds like a peaceful moment. What did you enjoy most?", { exact: true }).waitFor();
  await page.reload();
  await page.locator(".buddy-messages").getByText(diaryText, { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Entry date", { exact: true }).inputValue(), "2026-11-23");
  assert.equal((await snapshot()).profile.properties.preferences.length, 1, "Diary recommendations wait for later approval");
  await openList(page);
  await page.getByRole("button", { name: "New diary entry", exact: true }).click();
  await page.getByLabel("Entry date", { exact: true }).fill("2026-11-24");
  await page.getByLabel("Writing about", { exact: true }).selectOption("future");
  const hope = "I hope to become fluent in Spanish.";
  await send(hope, input => {
    assert.equal(input.diary_focus, "future"); assert(input.memories.some(m => m.content === diaryText));
    return { reply: "What would speaking Spanish make possible for you?", suggestions: [{ ...goal, category: "goal", keyword: "Learn Spanish", definition: "I aim to become fluent in Spanish.", evidence: hope }] };
  });
  await page.getByText("What would speaking Spanish make possible for you?", { exact: true }).waitFor();
  for (const width of [1366, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const view of ["diary", "review", "archive"]) {
      await tab(view).click();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight + 1), false, `${view} fits at ${width}px`);
      if ((width === 1366 || width === 390) && process.env.QFF_EDITOR_SCREENSHOT) {
        await page.waitForTimeout(100);
        await page.screenshot({ path: process.env.QFF_EDITOR_SCREENSHOT.replace(/\.png$/, `-buddy-${view}-${width}.png`) });
      }
    }
  }
  await page.setViewportSize({ width: 1366, height: 844 });
  await tab("review").click();
  await proposal("Quiet riverside walks").getByRole("button", { name: "Approve & save", exact: true }).click();
  await page.getByText('Saved “Quiet riverside walks” to your preferences.', { exact: true }).waitFor();
  const spanish = proposal("Learn Spanish");
  await spanish.getByRole("button", { name: "Approve & save", exact: true }).click();
  await spanish.locator(".buddy-error").waitFor();
  assert.equal(await spanish.getByRole("button", { name: "Approve & save", exact: true }).isDisabled(), true);
  await spanish.getByRole("button", { name: "Review latest", exact: true }).click();
  await page.getByText("Latest profile loaded.", { exact: false }).waitFor();
  await spanish.getByRole("button", { name: "Approve & save", exact: true }).click();
  await page.getByText('Saved “Learn Spanish” to your preferences.', { exact: true }).waitFor();
  saved = (await snapshot()).profile.properties.preferences;
  assert.equal(saved.length, 3); assert.equal(saved.find(p => p.keyword === "Learn Spanish").want_type, "goal");

  await tab("chat").click();
  await send("I also want a financial independence plan", () => ({ reply: "That sounds related to your existing goal. Check whether you want a separate entry.", suggestions: [{ ...goal, category: "want", keyword: "Financial independence plan", definition: "I want a written plan for financial independence.", evidence: "I also want a financial independence plan" }] }));
  await page.getByText("That sounds related to your existing goal.", { exact: false }).waitFor();
  await tab("review").click();
  const similar = proposal("Financial independence plan");
  assert.equal(await similar.getByRole("button", { name: "Approve & save", exact: true }).isDisabled(), true);
  await similar.getByRole("checkbox").check();
  assert.equal(await similar.getByRole("button", { name: "Approve & save", exact: true }).isEnabled(), true);
  await similar.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByText("Recommendation archived.", { exact: false }).waitFor();
  await checkBadge();
  const archived = (await memory()).memory.proposals.find(p => p.preference.keyword === "Financial independence plan");
  assert.equal(archived.status, "archived"); assert.match(archived.archived_at, /^\d{4}-\d{2}-\d{2}T/);
  await tab("archive").click();
  const archivedRow = page.locator(".buddy-archive-table tbody tr").filter({ hasText: "Financial independence plan" });
  await archivedRow.waitFor(); assert.equal(await archivedRow.getByText("I want a written plan for financial independence.", { exact: true }).count(), 1);
  await page.getByRole("searchbox", { name: "Search archive", exact: true }).fill("no such recommendation");
  await page.getByText("No matching recommendations", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await page.locator(".buddy-archive-table tbody tr").filter({ hasText: "Financial independence plan" }).waitFor();
  await page.reload();
  await page.locator('nav [data-view="preferences"]').click();
  await page.getByRole("heading", { name: "My preferences", exact: true }).waitFor();
  await page.getByRole("button", { name: "AI Buddy", exact: true }).click();
  await tab("archive").click();
  await page.locator(".buddy-archive-table tbody tr").filter({ hasText: "Financial independence plan" }).waitFor();
  await page.getByRole("button", { name: "Restore Financial independence plan", exact: true }).click();
  await page.getByText("Restored to Recommendations", { exact: false }).waitFor();
  await checkBadge();
  assert.equal((await memory()).memory.proposals.find(p => p.proposal_id === archived.proposal_id).status, "pending");
  assert.equal((await snapshot()).profile.properties.preferences.length, 3, "Restore does not approve");
  await tab("review").click();
  await proposal("Financial independence plan").getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByText("Recommendation archived.", { exact: false }).waitFor();
  await checkBadge();
  await tab("chat").click();
  await send("By independence I mean more freedom with my time", input => {
    assert(input.decisions.some(d => d.status === "archived" && d.recommendation?.keyword === "Financial independence plan"));
    return { reply: "That helps clarify your goal.", suggestions: [{ ...goal, category: "goal", evidence: "more freedom with my time", definition: "I want financial independence to have more freedom with my time.", source_preference_id: input.profile.preferences.find(p => p.keyword === "Financial independence").preference_id }] };
  });
  await page.getByText("That helps clarify your goal.", { exact: true }).waitFor();
  await tab("review").click();
  await card.getByRole("button", { name: "Approve & save", exact: true }).click();
  await page.getByText('Saved “Financial independence” to your preferences.', { exact: true }).waitFor();
  await checkBadge();
  saved = (await snapshot()).profile.properties.preferences;
  assert.equal(saved.length, 4); assert.equal(saved[0].superseded_by, saved[3].preference_id);
  await page.locator('nav button[data-view="buddy"]').click();
  await openList(page);
  await page.locator(".buddy-list-items li").filter({ hasText: "Diary · " }).locator("[data-delete-conversation]").click();
  await page.getByText("Saved conversation deleted.", { exact: false }).waitFor();
  assert.equal((await snapshot()).profile.properties.preferences.length, 4, "Deleting a diary keeps its approved preference");
  assert.equal((await memory()).memory.conversations.some(c => c.turns.some(t => t.content === diaryText)), false);
  await tab("chat").click();
  await send("Let's continue", () => ({ error: true }));
  await page.locator(".buddy-turn-status").waitFor();
  assert.equal((await memory()).memory.conversations.find(c => c.mode === "chat").turns.at(-1).content, "Let's continue");
  provider.replies.push(() => ({ reply: "Sure. What would you like to explore?", suggestions: [] }));
  await page.getByRole("button", { name: "Try Buddy again", exact: true }).click();
  await page.getByText("Sure. What would you like to explore?", { exact: true }).waitFor();
  assert.equal((await memory()).memory.conversations.flatMap(c => c.turns).filter(t => t.content === "Let's continue").length, 1);

  await send("I rent my home. I like tea except at night.", () => ({
    reply: "Is there a particular tea you prefer?", suggestions: [], profile_updates: [
      { source: 1, kind: "attribute", label: "Housing" }, { source: 2, kind: "like", label: "Tea" }
    ], clarification: "Is there a particular tea you prefer?"
  }));
  await page.getByText("Profile updated.", { exact: false }).waitFor();
  const updated = await snapshot();
  assert.equal(updated.profile.identity.details[0].value, "I rent my home.");
  assert.equal(updated.profile.properties.preferences.at(-1).definition, "I like tea except at night.");
  await page.getByRole("button", { name: "Attributes", exact: true }).click();
  await page.locator(".attribute-grid").getByText("I rent my home.").waitFor();
  await page.getByRole("button", { name: "AI Buddy", exact: true }).click();
  await tab("chat").click();

  const create = await fetch(`${backend}/api/v1/profiles`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ external_id: "BUDDY_OTHER", identity: { name: "Other buddy check" }, properties: { preferences: [] }, relations: { relations: [] } }) });
  assert.equal(create.status, 201);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await send("A delayed reply", async () => { await gate; return { reply: "This belongs only to the first profile.", suggestions: [] }; });
  await page.locator(".buddy-thinking").waitFor();
  await page.locator(".sidebar-bottom").click();
  await page.locator('#account-menu [data-action="open-profiles"]').click();
  await page.locator("#profile-select").selectOption("BUDDY_OTHER");
  await page.getByRole("button", { name: "Open profile", exact: true }).click();
  await page.locator('.buddy-workspace .buddy-empty').waitFor();
  const returned = page.waitForResponse(response => response.url().endsWith(`/${id}/buddy/messages`));
  release(); await returned;
  assert.equal(await page.locator(".buddy-message").count(), 0);
  await page.route("**/api/v1/ai-assistance", route => route.fulfill({ json: { available: false, reason: "Buddy is not connected yet." } }));
  await page.reload();
  await page.locator('nav [data-view="preferences"]').click();
  await page.getByRole("heading", { name: "My preferences", exact: true }).waitFor();
  await page.getByRole("button", { name: "AI Buddy", exact: true }).click();
  await page.getByText("Buddy is not connected yet.", { exact: false }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Send", exact: true }).isDisabled(), true);
  await tab("diary").click();
  await page.getByRole("textbox", { name: "Message Buddy", exact: true }).fill("An unsent diary entry");
  assert.equal(await page.getByRole("button", { name: "Save entry", exact: true }).isEnabled(), true);
  await page.unroute("**/api/v1/ai-assistance");
  assert.equal(provider.replies.length, 0);
  await checkChatExperience(page, backend, provider);
}


async function checkChatExperience(page, backend, provider) {
  const id = new URL(page.url()).searchParams.get("profile");
  const memory = async () => (await (await fetch(`${backend}/api/v1/profiles/${id}/buddy/memory`)).json()).memory;
  const input = page.getByRole("textbox", { name: "Message Buddy", exact: true });
  const open = async () => {
    await page.reload();
    await page.getByRole("button", { name: "AI Buddy", exact: true }).click();
    await openChat(page);
    await page.waitForFunction(() => !document.querySelector('#buddy-compose textarea')?.readOnly);
  };
  const screenshot = async name => {
    if (process.env.QFF_EDITOR_SCREENSHOT) await page.screenshot({ path: process.env.QFF_EDITOR_SCREENSHOT.replace(/\.png$/, `-chat-${name}.png`) });
  };
  const layout = () => page.evaluate(() => Object.fromEntries(
    ['.buddy-message-area', '.buddy-compose', '#buddy-compose textarea', '.buddy-send'].map(selector => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
      return [selector, { x, y, width, height }];
    })
  ));
  const unchanged = async (expected, state) => {
    const actual = await layout();
    for (const selector of Object.keys(expected)) for (const dimension of ['x', 'y', 'width', 'height']) {
      assert(Math.abs(actual[selector][dimension] - expected[selector][dimension]) < 1,
        `${state}: ${selector} ${dimension} stays at ${expected[selector][dimension]}, got ${actual[selector][dimension]}`);
    }
    assert.equal(await page.locator('.buddy-send').innerText(), 'Send', 'Sending does not change the button label');
    assert.equal(await page.locator('.buddy-conversation .buddy-notice').count(), 0);
    assert.equal(await page.locator('.buddy-composer-shell [role="status"]').count(), 0);
  };
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open();
  const emptyLayout = await layout();
  const before = provider.requests.length;
  await input.fill("한글 입력"); await input.press("Shift+Enter");
  assert.equal(await input.inputValue(), "한글 입력\n");
  await input.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await input.dispatchEvent("keydown", { key: "Enter", keyCode: 229 });
  assert.equal(provider.requests.length, before);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const reply = "That sounds like a welcome pause in a busy day. Having a little space to yourself can help you notice what you enjoy, without needing to turn every moment into a goal. What made that moment feel different from the rest of your day?";
  provider.replies.push(async () => { await gate; return { reply, suggestions: [{ category: 'like', keyword: 'Quiet time after work', definition: 'I enjoy a quiet moment after work.', evidence: 'I enjoyed a quiet moment after work today.', reason: 'You described enjoying a quiet moment.', affinity: 0.6, context: '', source_preference_id: null }] }; });
  await input.fill("I enjoyed a quiet moment after work today.\nA little room to relax.\nA pause in a busy day.");
  await unchanged(emptyLayout, 'Multiline draft');
  await input.press("Enter");
  await page.locator(".buddy-thinking").waitFor();
  await unchanged(emptyLayout, 'First message sending');
  assert.equal(await page.locator(".buddy-message.user").filter({ hasText: "I enjoyed a quiet moment" }).count(), 1, "The sent message appears before the AI reply");
  assert.equal(await input.inputValue(), "");
  await input.fill("Keep this next draft"); await input.press("Enter");
  const pendingLayouts = [];
  for (const [width, height] of [[1440, 900], [390, 844], [390, 600], [320, 568]]) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(100);
    pendingLayouts.push({ width, height, geometry: await layout() });
    const geometry = await page.evaluate(() => {
      const message = document.querySelector('.buddy-message-area').getBoundingClientRect();
      const compose = document.querySelector('.buddy-compose').getBoundingClientRect();
      return { overflow: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight + 1,
        messages: message.height, composeBottom: compose.bottom, viewport: innerHeight };
    });
    assert.equal(geometry.overflow, false); assert(geometry.messages >= 170, `Readable chat area at ${width}x${height}`);
    assert(geometry.composeBottom <= geometry.viewport - 34);
    await screenshot(`waiting-${width}-${height}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await input.dispatchEvent("compositionstart");
  const composing = await input.elementHandle();
  const returned = page.waitForResponse(response => response.url().endsWith(`/${id}/buddy/messages`));
  release(); await returned; await page.waitForTimeout(100);
  assert(await composing.evaluate(el => el.isConnected && el.dataset.composing === "true"), "An arriving reply does not replace the active IME input");
  await input.dispatchEvent("compositionend");
  const reveal = page.locator('[data-buddy-reveal]');
  await reveal.waitFor();
  assert((await reveal.innerText()).length < reply.length, "A new reply is revealed progressively");
  assert.equal(await input.inputValue(), "Keep this next draft");
  await page.getByRole("button", { name: "Show full reply", exact: true }).click();
  await unchanged(emptyLayout, 'Reply completed with a recommendation');
  assert.equal(await page.locator('.buddy-reply').last().innerText(), reply);
  assert.equal(provider.requests.length, before + 1, "Animation and double Enter do not make extra model calls");
  assert.equal(await page.locator('.buddy-message.user').count(), 1, "The optimistic turn is replaced without duplication");
  assert.equal((await memory()).proposals.filter(p => p.status === 'pending').length, 1);
  assert.equal(await page.locator('.buddy-feedback').count(), 0, 'Saving and recommendations do not insert a success banner');
  for (const { width, height, geometry } of pendingLayouts) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(100);
    await unchanged(geometry, `Completed reply at ${width}x${height}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await screenshot("conversation-desktop");
  const conversation = (await memory()).conversations[0];
  // Long history belongs to the disposable test profile, never a real profile.
  for (let n = 0; n < 12; n++) {
    provider.replies.push(() => ({ reply, suggestions: [] }));
    const response = await fetch(`${backend}/api/v1/profiles/${id}/buddy/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request_id: crypto.randomUUID(), conversation_id: conversation.conversation_id, mode: "chat", message: `Conversation layout check ${n}. ${"A reflection from the day. ".repeat(6)}` }) });
    assert.equal(response.status, 200);
  }
  await open();
  let finish;
  const waiting = new Promise(resolve => { finish = resolve; });
  provider.replies.push(async () => { await waiting; return { reply, suggestions: [] }; });
  await input.fill("A new reply while I read earlier messages"); await input.press("Enter");
  await page.locator('.buddy-thinking').waitFor();
  const log = page.locator('.buddy-messages');
  await log.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')); });
  await page.getByRole('button', { name: 'Jump to latest message' }).waitFor();
  finish();
  await reveal.waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-buddy-reveal]'));
  assert.equal(await log.evaluate(el => el.scrollTop), 0, "Incoming text does not pull readers away from earlier messages");
  await page.getByRole('button', { name: 'Jump to latest message' }).click();
  assert(await log.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop < 2));
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(100);
  assert(await log.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop < 2), "Resizing keeps the latest message visible when already following it");
  await screenshot("conversation-mobile");
  await page.emulateMedia({ reducedMotion: 'reduce' });
  provider.replies.push(() => ({ reply: "A complete reply with reduced motion.", suggestions: [] }));
  await input.fill("Reduced motion check"); await input.press("Enter");
  await page.getByText("A complete reply with reduced motion.", { exact: true }).waitFor();
  assert.equal(await reveal.count(), 0, "Reduced motion skips the text animation");
  const beforeError = await layout();
  await page.route('**/buddy/messages', route => route.fulfill({ status: 503, json: { error: 'Temporary connection failure' } }), { times: 1 });
  await input.fill("Retain this message if delivery fails"); await input.press("Enter");
  await page.getByRole('alert').filter({ hasText: 'Temporary connection failure' }).waitFor();
  await unchanged(beforeError, 'Connection error');
  assert.equal(await page.locator('.buddy-message.user').filter({ hasText: 'Retain this message if delivery fails' }).count(), 1);
  await input.fill("My next unsent draft");
  provider.replies.push(() => ({ reply: "Your retry arrived once.", suggestions: [] }));
  await page.getByRole('button', { name: 'Try Buddy again', exact: true }).click();
  await page.getByText('Your retry arrived once.', { exact: true }).waitFor();
  await unchanged(beforeError, 'Retry completed');
  assert.equal(await input.inputValue(), "My next unsent draft");
  assert.equal((await memory()).conversations.flatMap(c => c.turns).filter(t => t.content === "Retain this message if delivery fails").length, 1);
  provider.replies.push(() => ({ reply: "Saved before the response was lost.", suggestions: [] }));
  await page.route('**/buddy/messages', async route => {
    await route.fetch();
    await route.fulfill({ status: 503, json: { error: 'Response lost after saving' } });
  }, { times: 1 });
  await input.fill("Reconcile a saved message"); await input.press("Enter");
  await page.getByRole('alert').filter({ hasText: 'Response lost after saving' }).waitFor();
  await input.fill("Preserve this draft during reload");
  const calls = provider.requests.length;
  await page.getByRole('button', { name: 'Reload memory', exact: true }).click();
  await page.getByText('Saved before the response was lost.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Send', exact: true }).isEnabled(), true);
  assert.equal(await input.inputValue(), "Preserve this draft during reload");
  assert.equal(provider.requests.length, calls, "Memory reload recovers delivery without another model call");
  assert.equal(provider.replies.length, 0);
}

export async function checkRecommendationFeedback(page, backend, provider) {
  const id = "RECOMMENDATION_OWNER";
  const created = await fetch(`${backend}/api/v1/profiles`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ external_id: id,
    identity: { name: "Recommendation test" }, properties: { preferences: [] }, relations: { relations: [] } }) });
  assert.equal(created.status, 201);
  const origin = new URL(page.url()).origin;
  const memory = async () => (await (await fetch(`${backend}/api/v1/profiles/${id}/buddy/memory`)).json()).memory;
  const profile = async () => (await (await fetch(`${backend}/api/v1/profiles/${id}`)).json()).profile;
  const before = await profile();
  await page.goto(`${origin}/?profile=${id}`);
  await page.getByRole("button", { name: "AI Buddy", exact: true }).click();
  const composer = page.getByRole("textbox", { name: "Message Buddy", exact: true });
  const question = "I am tired after work. Suggest something quiet that costs nothing.";
  const firstReply = "Try a short walk; it is a gentle way to unwind without spending money.";
  provider.replies.push(() => ({ reply: firstReply, recommendation: true, suggestions: [] }));
  await composer.fill(question);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText(firstReply, { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Recommendations', exact: true }).click();
  await page.getByRole('heading', { name: 'Ideas from Buddy', exact: true }).waitFor();
  await page.getByText(firstReply, { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Continue conversation', exact: true }).click();
  await composer.waitFor();
  await page.getByText(firstReply, { exact: true }).waitFor();
  await composer.fill("Keep this draft");
  for (const viewport of [{ width: 1366, height: 844 }, { width: 375, height: 812 }, { width: 320, height: 740 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await improve(page);
    const button = page.getByRole("button", { name: "Not for now", exact: true });
    const bounds = await button.boundingBox();
    assert(bounds.height >= 44 && bounds.x >= 0 && bounds.x + bounds.width <= viewport.width && bounds.y >= 0 && bounds.y + bounds.height <= viewport.height);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({ width: 1366, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const revised = "Read a book you already have; it is quiet and you can stay at home.";
  provider.replies.push(input => {
    assert.equal(input.rewrite_request.kind, "another_suggestion");
    assert.equal(input.rewrite_request.original_question, question);
    assert.equal(input.rewrite_request.previous_reply, firstReply);
    return { reply: revised, recommendation: true, suggestions: [{ invalid: true }] };
  });
  await improve(page);
  await page.getByRole("button", { name: "Another suggestion", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.getByText(revised, { exact: true }).waitFor();
  assert.equal(await composer.inputValue(), "Keep this draft");
  const acknowledgment = "Okay, we can leave that for now.";
  provider.replies.push(input => {
    assert.equal(input.rewrite_request.kind, "not_now");
    assert.equal(input.rewrite_request.previous_reply, revised);
    return { reply: acknowledgment, recommendation: false, suggestions: [] };
  });
  await improve(page);
  await page.getByRole("button", { name: "Not for now", exact: true }).click();
  await page.getByText(acknowledgment, { exact: true }).waitFor();
  const calls = provider.requests.length;
  await page.reload();
  await page.getByRole("button", { name: "AI Buddy", exact: true }).click();
  await page.getByText(acknowledgment, { exact: true }).waitFor();
  assert.equal(provider.requests.length, calls, "Reload does not regenerate recommendations");
  assert.equal(await page.locator(".buddy-message.assistant").last().locator('[data-feedback="not_now"]').count(), 0);
  assert.equal(await page.locator('[data-feedback="another_suggestion"]').count(), 2);
  const saved = await memory();
  assert.deepEqual(saved.conversations[0].turns.map(t => t.feedback?.kind ?? null), [null, "another_suggestion", "not_now"]);
  assert.equal(saved.proposals.length, 0);
  assert.deepEqual(await profile(), before, "Recommendation feedback never changes official identity data");
  if (process.env.QFF_EDITOR_SCREENSHOT) await page.screenshot({ path: process.env.QFF_EDITOR_SCREENSHOT.replace(/\.png$/, "-recommendation-feedback.png") });
  await openList(page);
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  provider.replies.push(input => {
    assert.deepEqual(input.conversation_feedback, []);
    return { reply: "Hello again.", recommendation: false, suggestions: [] };
  });
  await composer.fill("Hello");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Hello again.", { exact: true }).waitFor();
  assert.equal(await page.locator('[data-feedback="another_suggestion"]').count(), 0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
}

export async function checkReplyFeedback(page, backend, provider) {
  const id = "FEEDBACK_OWNER";
  const created = await fetch(`${backend}/api/v1/profiles`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ external_id: id, identity: { name: "Feedback test" }, properties: { preferences: [] }, relations: { relations: [] } }) });
  assert.equal(created.status, 201);
  const origin = new URL(page.url()).origin;
  const memory = async () => (await (await fetch(`${backend}/api/v1/profiles/${id}/buddy/memory`)).json()).memory;
  await page.goto(`${origin}/?profile=${id}`);
  await page.getByRole("button", { name: "AI Buddy", exact: true }).click();
  const composer = page.getByRole("textbox", { name: "Message Buddy", exact: true });
  provider.replies.push(() => ({ reply: "Try an outdoor activity.", suggestions: [] }));
  await composer.fill("Plan a quiet afternoon without a car.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Try an outdoor activity.", { exact: true }).waitFor();
  const initial = (await memory()).conversations[0].turns[0];
  await composer.fill("Keep my unsent draft");
  const composerY = (await page.locator("#buddy-compose").boundingBox()).y;
  provider.replies.push(input => {
    assert.equal(input.rewrite_request.original_question, "Plan a quiet afternoon without a car.");
    assert.equal(input.rewrite_request.previous_reply, "Try an outdoor activity.");
    assert.equal(input.rewrite_request.kind, "more_specific");
    return { reply: "Walk to a quiet park and bring a book for a 30-minute break.", suggestions: [{ invalid: true }] };
  });
  await improve(page);
  await page.getByRole("button", { name: "Be more specific", exact: true }).click();
  await page.getByText("Walk to a quiet park and bring a book for a 30-minute break.", { exact: true }).waitFor();
  assert.equal(await composer.inputValue(), "Keep my unsent draft");
  assert.equal((await page.locator("#buddy-compose").boundingBox()).y, composerY, "Feedback does not move the composer");
  let saved = await memory();
  assert.equal(saved.conversations[0].turns.length, 2);
  assert.equal(saved.conversations[0].turns[0].reply, initial.reply);
  assert.equal(saved.proposals.length, 0, "Rewriting never extracts recommendations");
  for (const width of [1366, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await improve(page);
    const button = page.getByRole("button", { name: "You misunderstood", exact: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const size = await button.boundingBox(); assert(size.height >= 44 && size.x >= 0 && size.x + size.width <= width);
    if (process.env.QFF_EDITOR_SCREENSHOT) await page.screenshot({ path: process.env.QFF_EDITOR_SCREENSHOT.replace(/\.png$/, `-reply-feedback-${width}.png`) });
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({ width: 1366, height: 844 });
  provider.replies.push(() => ({ error: true }));
  await improve(page);
  await page.getByRole("button", { name: "You misunderstood", exact: true }).click();
  await page.getByRole("button", { name: "Try Buddy again", exact: true }).waitFor();
  assert.equal(await composer.inputValue(), "Keep my unsent draft");
  await page.reload();
  await page.getByRole("button", { name: "AI Buddy", exact: true }).click();
  provider.replies.push(input => {
    assert.equal(input.rewrite_request.original_question, "Plan a quiet afternoon without a car.");
    assert.equal(input.rewrite_request.kind, "misunderstood");
    return { reply: "Let's focus on a quiet afternoon within walking distance.", suggestions: [] };
  });
  await page.getByRole("button", { name: "Try Buddy again", exact: true }).click();
  await page.getByText("Let's focus on a quiet afternoon within walking distance.", { exact: true }).waitFor();
  saved = await memory();
  assert.equal(saved.conversations[0].turns.length, 3, "Retry reuses the failed feedback turn");
  assert.equal(saved.conversations[0].turns[2].usage.length, 2);
  provider.replies.push(input => {
    assert.equal(input.rewrite_request.kind, "too_generic");
    return { reply: "Pack water and a book, walk to a nearby quiet spot, and spend half an hour reading.", suggestions: [] };
  });
  await improve(page);
  await page.getByRole("button", { name: "Too generic", exact: true }).click();
  await page.getByText("Pack water and a book, walk to a nearby quiet spot, and spend half an hour reading.", { exact: true }).waitFor();
  provider.replies.push(input => {
    assert.equal(input.conversation_feedback.length, 3); assert.equal(input.rewrite_request, undefined);
    return { reply: "Bring water and a light snack.", suggestions: [] };
  });
  await composer.fill("What should I bring?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Bring water and a light snack.", { exact: true }).waitFor();
  await openList(page);
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  provider.replies.push(input => {
    assert.deepEqual(input.conversation_feedback, []);
    return { reply: "A fresh conversation.", suggestions: [] };
  });
  await composer.fill("Hello again");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("A fresh conversation.", { exact: true }).waitFor();
}
