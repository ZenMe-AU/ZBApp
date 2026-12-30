/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
// Real browser → QFFIdentity → IDT → Identity Repository → disposable synthetic JSON.
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";
import { startBuddyProvider } from "./buddy-browser-check.mjs";

const here = dirname(fileURLToPath(import.meta.url)), require = createRequire(import.meta.url);
const temp = await mkdtemp(join(tmpdir(), "qff-idt-browser-"));
const backend = "http://127.0.0.1:17191", idt = "http://127.0.0.1:17193", frontend = "http://127.0.0.1:15191";
const processes = [];
let browser, provider;
function start(command, args, cwd, env) {
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", data => { logs = (logs + data).slice(-6000); });
  child.on("error", error => { logs += error.message; }); processes.push(child);
  return { child, logs: () => logs };
}
async function ready(url, process) {
  for (let i = 0; i < 120; i++) {
    if (process.child.exitCode !== null) throw new Error(process.logs());
    try { if ((await fetch(url)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(process.logs());
}
async function api(path, method = "GET", body, headers = {}) {
  const response = await fetch(`${backend}/api/v1${path}`, { method, headers: { "Content-Type": "application/json", ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert(response.ok, `Repository ${path}: ${response.status}`); return response.json();
}
try {
  provider = await startBuddyProvider();
  const repo = start("func", ["start", "--address", "127.0.0.1", "--port", "17191"], resolve(here, "../IdentityRepository"), {
    FUNCTIONS_WORKER_RUNTIME: "node", QFF_FIXTURE_MODE: "1", QFF_IDENTITY_ROOT: temp, QFF_AI_MODE: "disabled",
  });
  await ready(`${backend}/api/v1/profiles`, repo);
  const twin = start("func", ["start", "--address", "127.0.0.1", "--port", "17193"], resolve(here, "../IDT/func"), {
    FUNCTIONS_WORKER_RUNTIME: "node", QFF_FIXTURE_MODE: "1", QFF_IDENTITY_API_URL: backend,
    IDT_MCP_ENABLED: process.env.QFF_TEST_MCP === "1" ? "1" : "0", IDT_AI_MODE: "live", IDT_LLM_BASE_URL: provider.url, IDT_LLM_MODEL: "synthetic-test", IDT_LLM_API_KEY: "", IDT_LLM_TIMEOUT_MS: "10000",
  });
  await ready(`${idt}/api/v1/health`, twin);
  const vite = start(process.execPath, [join(dirname(require.resolve("vite/package.json")), "bin/vite.js"), "--host", "127.0.0.1", "--port", "15191", "--strictPort"], here, { QFF_IDENTITY_API_URL: backend, QFF_IDT_API_URL: idt });
  await ready(frontend, vite);
  const preferenceId = "11111111-1111-4111-8111-111111111111";
  const preference = { preference_id: preferenceId, keyword: "Sports cars", definition: "Enjoys lightweight sports cars.", kind: "interest", personas: [{ persona: "", affinity: 0.8 }] };
  for (const [id, name] of [["DT", "Synthetic Taylor"], ["OT", "Synthetic Morgan"]]) {
    await api("/profiles", "POST", { external_id: id, identity: { name, summary: `PRIVATE_PROFILE_${id}` }, properties: { preferences: id === "DT" ? [preference] : [] }, relations: { relations: [] } });
  }
  const file = (id, kind) => join(temp, id, `${id}-${kind}.json`);
  await writeFile(file("DT", "buddy"), JSON.stringify({ version: 1, identity_id: "DT", conversations: [], proposals: [], private_sentinel: "PRIVATE_BUDDY_SENTINEL" }));
  const originals = new Map();
  for (const id of ["DT", "OT"]) for (const kind of ["identity", "properties", "relations"]) originals.set(file(id, kind), await readFile(file(id, kind), "utf8"));
  const buddyBefore = await readFile(file("DT", "buddy"), "utf8");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(15000);
  const errors = [], requests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => requests.push(request.url()));
  await page.goto(`${frontend}/?profile=DT`);
  await page.getByRole("button", { name: "View my digital twin", exact: true }).click();
  await page.getByRole("heading", { name: "Synthetic Taylor’s digital twin", exact: true }).waitFor();
  await page.getByRole("button", { name: "View test code", exact: true }).click();
  const codeDialog = page.getByRole("dialog", { name: "Digital Twin test code", exact: true });
  await codeDialog.getByText(/lines · Read only/).waitFor();
  assert.equal(await codeDialog.locator("code").textContent(), await readFile(resolve(here, "../IDT/mcp/testing/README.md"), "utf8"));
  await codeDialog.getByLabel("Test source file").selectOption("benchmark");
  await page.waitForFunction(() => document.querySelector(".twin-code-path")?.textContent?.endsWith("compare-flows.ts"));
  assert.equal(await codeDialog.locator("code").textContent(), await readFile(resolve(here, "../IDT/mcp/testing/compare-flows.ts"), "utf8"));
  await page.screenshot({ path: "/tmp/qff-twin-code-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await codeDialog.evaluate(el => el.getBoundingClientRect().width <= innerWidth && el.scrollWidth <= el.clientWidth + 1), "Code viewer must fit mobile width");
  await page.screenshot({ path: "/tmp/qff-twin-code-mobile.png" });
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("button", { name: "View test code", exact: true }).evaluate(el => el === document.activeElement), true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  assert.equal((await page.request.get(`${frontend}/__idt-code?file=../../IDT/func/local.settings.json`)).status(), 404);
  assert.equal((await page.request.post(`${frontend}/__idt-code?file=benchmark`)).status(), 405);
  await page.getByRole("button", { name: "View Prompt" }).click();
  await page.locator(".twin-prompt .prompt-bar [aria-label=Reload]:enabled").waitFor();
  assert.equal(await page.locator(".twin-prompt [data-file]").count(), 0);
  assert.equal(await page.locator("qff-prompt-pane").evaluate(el => el.view.state.doc.toString()), await readFile(join(here, "prompts/digital-twin.md"), "utf8"));
  await page.getByRole("button", { name: "Close prompt" }).click();
  assert.equal(provider.requests.length, 0, "Viewing the twin makes no LLM call");
  assert(requests.some(url => url.includes("/idt-api/v1/twin/DT")));
  assert(!requests.some(url => url.includes("/twin-source")), "The browser never reads twin sources directly");
  assert.equal(await page.locator(".saved-indicator").isVisible(), false, "An exploration must not claim it was saved to the profile");
  const settingsButton = page.getByRole("button", { name: "Digital twin settings", exact: true });
  const settingsDialog = page.getByRole("dialog", { name: "Digital twin settings", exact: true });
  const composerLayout = () => page.locator(".twin-composer").boundingBox();
  assert.equal(await page.getByLabel("Use profile details", { exact: true }).isVisible(), false, "Secondary controls are absent from the conversation");
  assert.equal(await page.locator(".twin-toolbar, .twin-footnote").count(), 0);
  let checkedLiveProgress = false;
  const send = async (question, reply, evidence = [], unknowns = [], status = "uncertain", check) => {
    const inspectProgress = !checkedLiveProgress;
    let release;
    const gate = inspectProgress ? new Promise(resolve => { release = resolve; }) : Promise.resolve();
    provider.replies.push(async input => { await gate; check?.(input); return { status, reply, evidence, unknowns }; }, () => ({ approved: true, ...(unknowns.length ? { gaps: [{
      question: question.includes("Morgan") ? "How do you feel about sports cars?" : "What terms would you consider for a car sale?",
      missing_information: unknowns[0], reason: "Needed to assess the scenario.",
    }] } : {}) }));
    await page.getByRole("textbox", { name: "Explore a scenario", exact: true }).fill(question);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    if (inspectProgress) {
      try {
        await page.locator(".twin-turn:last-child .twin-activity").waitFor();
        await page.locator(".twin-turn:last-child .twin-activity summary").click();
        if (process.env.QFF_TEST_MCP === "1") {
          await page.getByText("read_preferences", { exact: true }).first().waitFor();
          await page.waitForFunction(() => document.querySelector(".twin-turn:last-child .twin-activity")?.textContent.includes("Information checked"));
        }
        assert.equal(await page.getByText(reply, { exact: true }).count(), 0, "Progress is visible before the model completes");
        checkedLiveProgress = true;
      } finally { release(); }
    }
    await page.getByText(reply, { exact: true }).waitFor();
  };
  const source = { source_id: `preference:${preferenceId}`, quote: preference.definition };
  await send("Would Taylor accept $10,000 for this Volkswagen?", "Taylor likes sports cars, but I cannot determine a selling decision without ownership, selling intent and acceptable terms.", [source], ["Ownership, selling intent and an acceptable price."], "uncertain", input => {
    assert.doesNotMatch(JSON.stringify(input), /PRIVATE_PROFILE|PRIVATE_BUDDY|Synthetic Morgan/);
  });
  await page.getByText("Still needed", { exact: true }).waitFor();
  const audit = JSON.parse((await readFile(join(temp, "DT/DT-twin-history.jsonl"), "utf8")).trim().split("\n").at(-1));
  assert.equal(audit.scope, "preview");
  assert.match(audit.reply, /Taylor likes sports cars/);
  assert.equal(JSON.parse(await readFile(file("DT","missing-info"),"utf8")).questions[0].question, "What terms would you consider for a car sale?");
  await page.getByText("Sources used (1)", { exact: true }).click();
  await page.locator(".twin-evidence blockquote").getByText(preference.definition, { exact: true }).waitFor();
  const historyButton = page.getByRole("button", { name: "Chat history", exact: true });
  const historyPanel = page.getByRole("dialog", { name: "Your chats", exact: true });
  await page.getByRole("textbox", { name: "Explore a scenario", exact: true }).fill("Draft for the original chat");
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  await send("A separate scenario", "A separate synthetic answer.", [], [], "general", input => assert.deepEqual(input.history, []));
  await historyButton.click();
  assert.equal(await historyPanel.locator("[data-twin-chat]").count(), 2);
  await historyPanel.getByRole("button", { name: /Would Taylor accept/ }).click();
  assert.equal(await page.getByRole("textbox", { name: "Explore a scenario", exact: true }).inputValue(), "Draft for the original chat");
  assert.equal(await page.getByText("A separate synthetic answer.", { exact: true }).count(), 0);
  const firstView = await (await fetch(`${idt}/api/v1/twin/DT`)).json();
  const inputId = "33333333-3333-4333-8333-333333333333";
  const observation = { version: 1, identity_id: "DT", inputs: [{ input_id: inputId, identity_id: "DT", source_identity_id: "synthetic-dealer", source_type: "service", input_type: "observation", content: "Asked about Volkswagen service costs.", created_at: "2026-12-01T00:00:00Z", status: "received", confidence: 0.6 }] };
  await writeFile(file("DT", "input"), JSON.stringify(observation));
  await send("What factors could influence that decision?", "A dealer reports an enquiry about service costs. That observation is unverified; it could suggest a question about running costs, not willingness to sell.", [{ source_id: `input:${inputId}`, quote: observation.inputs[0].content }], [], "uncertain", input => {
    assert.equal(input.history.length, 2, "Follow-up uses the conversation without treating it as evidence");
    assert(input.sources.some(source => source.id === `input:${inputId}`), "Each request reloads new external observations");
  });
  const nextView = await (await fetch(`${idt}/api/v1/twin/DT`)).json();
  assert.notEqual(nextView.twin_version, firstView.twin_version);
  await page.getByText("Sources used (1)", { exact: true }).last().click();
  await page.getByText("Reported by an external source; not a confirmed identity fact.", { exact: true }).waitFor();

  for (const viewport of [{ width: 375, height: 812 }, { width: 320, height: 740 }, { width: 844, height: 390 }, { width: 1440, height: 1000 }]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const layout = await page.evaluate(() => {
      const composer = document.querySelector(".twin-composer").getBoundingClientRect();
      const transcript = document.querySelector(".twin-messages");
      return { x: composer.x, right: composer.right, bottom: composer.bottom, height: transcript.clientHeight, overflow: document.documentElement.scrollWidth > innerWidth };
    });
    assert(!layout.overflow && layout.x >= 0 && layout.right <= viewport.width + 1 && layout.bottom <= viewport.height && layout.height > 40, JSON.stringify({ viewport, layout }));
    assert.equal(await page.locator(".topbar").count(), 1);
    const before = await composerLayout();
    await page.getByRole("textbox", { name: "Explore a scenario", exact: true }).fill("Keep my next draft");
    await settingsButton.focus();
    await page.keyboard.press("Enter");
    await settingsDialog.waitFor();
    assert.deepEqual(await composerLayout(), before, "Settings must not shift the composer");
    const bounds = await settingsDialog.boundingBox();
    assert(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width + 1 && bounds.y + bounds.height <= viewport.height + 1);
    await settingsDialog.getByRole("button", { name: "Apply", exact: true }).focus();
    await page.keyboard.press("Tab");
    assert.equal(await settingsDialog.getByRole("button", { name: "Close digital twin settings" }).evaluate(el => el === document.activeElement), true);
    await settingsDialog.getByLabel("Use profile details", { exact: true }).check();
    await page.keyboard.press("Escape");
    assert.equal(await settingsButton.evaluate(el => el === document.activeElement), true);
    assert.equal(await page.getByRole("textbox", { name: "Explore a scenario", exact: true }).inputValue(), "Keep my next draft");
    assert.deepEqual(await composerLayout(), before);
    await historyButton.click();
    const historyBounds = await historyPanel.boundingBox();
    assert(historyBounds && historyBounds.x >= 0 && historyBounds.y >= 0 && historyBounds.x + historyBounds.width <= viewport.width + 1);
    assert.deepEqual(await composerLayout(), before, "History panel must not shift the conversation");
    await historyPanel.locator("[data-twin-chat]").last().focus();
    await page.keyboard.press("Tab");
    assert(await historyPanel.getByRole("button", { name: "Close chat history" }).evaluate(el => el === document.activeElement));
    await page.keyboard.press("Escape");
    assert(await historyButton.evaluate(el => el === document.activeElement));
    if (viewport.width === 375) await page.screenshot({ path: "/tmp/qff-digital-twin-mobile.png" });
  }
  await page.screenshot({ path: "/tmp/qff-digital-twin-desktop.png" });

  // Real source changes must influence the next query, without changing an old response.
  const snapshot = await api("/profiles/DT");
  const updated = { ...preference, definition: "Prefers inexpensive maintenance over performance." };
  const { preference_id: _id, ...updateFields } = updated;
  await api(`/profiles/DT/preferences/${preferenceId}`, "PUT", updateFields, { "If-Match": snapshot.revision });
  originals.set(file("DT", "properties"), await readFile(file("DT", "properties"), "utf8"));
  await send("What about a different offer?", "Their current preference emphasizes maintenance cost. The offer still needs their confirmation.", [{ source_id: source.source_id, quote: updated.definition }], [], "grounded", input => {
    assert(input.sources.some(source => source.text.includes(updated.definition)));
    assert(!input.sources.some(source => source.text.includes(preference.definition)));
  });

  provider.replies.push(() => ({ status: "grounded", reply: "UNSUPPORTED_PRICE_SENTINEL", evidence: [{ source_id: source.source_id, quote: updated.definition }], unknowns: [] }), () => ({ approved: false }));
  await page.getByRole("textbox", { name: "Explore a scenario", exact: true }).fill("Can you negotiate $12,000?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByRole("button", { name: "Try digital twin again", exact: true }).waitFor();
  assert(!await page.getByText("UNSUPPORTED_PRICE_SENTINEL", { exact: true }).count());
  provider.replies.push(() => ({ status: "uncertain", reply: "We can discuss that as a hypothetical counteroffer, subject to Taylor's confirmation.", evidence: [], unknowns: ["Taylor's acceptable terms."] }), () => ({ approved: true }));
  await page.getByRole("button", { name: "Try digital twin again", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.getByText("We can discuss that as a hypothetical counteroffer, subject to Taylor's confirmation.", { exact: true }).waitFor();
  assert.equal(await page.locator(".twin-question").filter({ hasText: "Can you negotiate $12,000?" }).count(), 1);

  await settingsButton.click();
  assert.equal(await settingsDialog.getByLabel("Use profile details", { exact: true }).isChecked(), false, "Escape cancels the setting change");
  await settingsDialog.getByLabel("Use profile details", { exact: true }).check();
  await settingsDialog.getByRole("button", { name: "Apply", exact: true }).click();
  await page.getByRole("heading", { name: "Synthetic Taylor’s digital twin", exact: true }).waitFor();
  await send("How would you protect personal details?", "I would avoid sharing unrelated personal details with an external business.", [], [], "general", input => assert.match(JSON.stringify(input.sources), /PRIVATE_PROFILE_DT/));
  await settingsButton.click();
  await settingsDialog.getByLabel("Use profile details", { exact: true }).uncheck();
  await settingsDialog.getByRole("button", { name: "Apply", exact: true }).click();
  await page.getByRole("heading", { name: "Synthetic Taylor’s digital twin", exact: true }).waitFor();
  await send("Let's try a fresh question.", "We can explore a new hypothetical scenario.", [], [], "general", input => {
    assert.deepEqual(input.history, []); assert.doesNotMatch(JSON.stringify(input.sources), /PRIVATE_PROFILE/);
  });
  assert.equal(await readFile(file("DT", "buddy"), "utf8"), buddyBefore, "Twin exploration never changes Buddy memory");

  // Switching while an answer is in flight must discard the previous profile's late result.
  let release;
  provider.replies.push(() => new Promise(resolve => { release = () => resolve({ status: "general", reply: "LATE_TAYLOR_REPLY", evidence: [], unknowns: [] }); }), () => ({ approved: true }));
  await page.getByRole("textbox", { name: "Explore a scenario", exact: true }).fill("Slow response");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  for (let i = 0; !release && i < 100; i++) await page.waitForTimeout(50);
  assert(release);
  await page.locator(".sidebar-bottom").click();
  await page.locator('#account-menu [data-action="open-profiles"]').click();
  await page.getByLabel("Saved profile", { exact: true }).selectOption("OT");
  await page.getByRole("button", { name: "Open profile", exact: true }).click();
  await page.getByRole("heading", { name: "Synthetic Morgan’s digital twin", exact: true }).waitFor();
  release();
  await page.waitForTimeout(250);
  assert(!await page.getByText("LATE_TAYLOR_REPLY", { exact: true }).count());
  await send("Does Morgan like sports cars?", "I don't have a recorded preference for Morgan about sports cars.", [], ["Morgan's preference about sports cars."], "uncertain", input => {
    assert.equal(input.identity_id, "OT"); assert.deepEqual(input.history, []);
    assert(!input.sources.some(source => source.id === `preference:${preferenceId}`));
  });
  await page.reload();
  await page.getByRole("button", { name: "View my digital twin", exact: true }).click();
  await page.getByText("I don't have a recorded preference for Morgan about sports cars.", { exact: true }).waitFor();
  assert.equal(await page.locator(".twin-turn").count(), 1, "Selected chat survives reload in this browser");
  await historyButton.click();
  assert.equal(await historyPanel.locator("[data-twin-chat]").count(), 1, "Another fixture's chat history stays separate");
  await page.keyboard.press("Escape");
  await page.route("**/idt-api/**", route => route.abort());
  await page.getByRole("button", { name: "Preferences", exact: true }).click();
  await page.getByRole("button", { name: "View my digital twin", exact: true }).click();
  await page.getByRole("button", { name: "Retry connection", exact: true }).waitFor();
  await page.unroute("**/idt-api/**");
  await page.getByRole("button", { name: "Retry connection", exact: true }).click();
  await page.getByRole("button", { name: "Send", exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('.twin-composer button[type="submit"]').disabled);
  for (const [file, content] of originals) assert.equal(await readFile(file, "utf8"), content, "Twin never writes source profiles");
  assert.deepEqual((await readdir(join(temp, "OT"))).filter(name => name.endsWith(".json")).sort(), ["OT-identity.json", "OT-missing-info.json", "OT-properties.json", "OT-relations.json"]);
  assert.deepEqual(JSON.parse(await readFile(file("OT","missing-info"), "utf8")).questions.map(q => q.question), ["How do you feel about sports cars?"]);
  assert.deepEqual(errors, []);
  if (process.env.QFF_TEST_MCP === "1") assert(provider.toolCalls.length > 0, "Browser conversations must execute real MCP tools");
  console.log("PASS: IDT API boundary, grounded/uncertain replies, independent review, external attribution, source freshness, source/Buddy preservation, profile switching, retry, reload and responsive keyboard UI.");
} finally {
  await browser?.close();
  for (const child of processes.reverse()) { try { process.kill(-child.pid, "SIGTERM"); } catch {} }
  await provider?.close();
  await rm(temp, { recursive: true, force: true });
}
