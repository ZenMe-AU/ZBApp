// Run from QFFIdentity with node prompt-browser-check.mjs. Only edit disposable copies.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "vite";
import { chromium } from "@playwright/test";
import { promptFiles } from "./prompt-files.ts";

const root = await mkdtemp(join(tmpdir(), "qff-prompts-"));
const prompts = join(root, "QFFIdentity/prompts");
let browser, server;
try {
  await cp("prompts", prompts, { recursive: true });
  for (const path of ["IdentityRepository/src/organizer-prompt.ts", ...["twin", "provider", "http", "events"].map(name => "IDT/func/src/" + name + ".ts")])
    await cp("../" + path, join(root, path));
  const buddy = await import(join(root, "IdentityRepository/src/organizer-prompt.ts"));
  const twin = await import(join(root, "IDT/func/src/twin.ts"));
  server = await createServer({ configFile: false, plugins: [promptFiles(prompts)], server: { host: "127.0.0.1", port: 15281 } });
  await server.listen();
  const url = server.resolvedUrls.local[0];
  assert.equal((await fetch(url + "__qff/prompts/buddy")).status, 403);
  assert.equal((await fetch(url + "__qff/prompts/other", { headers: { "X-QFF-Editor": "1" } })).status, 404);
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(url + "src/style.css");
  await page.evaluate(async () => {
    document.body.innerHTML = '<section style="width:1000px;height:650px"></section>';
    const { mountPromptEditor, openTwinPrompt } = await import("/src/prompt-editor.ts");
    mountPromptEditor(document.querySelector("section"));
    window.openTwinPrompt = openTwinPrompt;
  });
  const original = buddy.readBuddyPrompt();
  for (const name of ["buddy", "classification", "profile-organizer", "digital-twin"]) {
    const isTwin = name === "digital-twin";
    if (isTwin) await page.evaluate(() => window.openTwinPrompt());
    else await page.locator(`[data-file="${name}"]`).click();
    const panel = page.locator(isTwin ? "dialog" : "body > section");
    await panel.locator(".prompt-bar [aria-label=Reload]:enabled").waitFor();
    const field = panel.getByLabel("Prompt text");
    if (!isTwin) await panel.locator("[data-file=buddy]:enabled").waitFor({state:"attached"});
    const initial = await panel.locator("qff-prompt-pane").evaluate(el => el.view.state.doc.toString());
    const replace = async text => {
      await field.click();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.insertText(text);
    };
    const save = panel.getByText("Save & Reload");
    if (name === "buddy") {
      await panel.locator("nav button").nth(2).click();
      assert.match(await panel.locator(".prompt-status").innerText(), /Ln 3/);
      await page.keyboard.press("ControlOrMeta+f");
      await panel.locator(".cm-search input").first().pressSequentially("classification");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
      assert.equal(await panel.locator("qff-prompt-pane").evaluate(el => {
        const state = el.view.state, selection = state.selection.main;
        return state.sliceDoc(selection.from, selection.to);
      }), "classification");
      await replace("missing marker");
      await save.click();
      await panel.getByText(/Keep exactly one/).waitFor();
      assert.equal(buddy.readBuddyPrompt(), original);
      await panel.locator("[data-file=classification]").click();
      await panel.locator("[data-file=buddy]").click();
      assert.equal(await panel.locator("qff-prompt-pane").evaluate(el => el.view.state.doc.toString()), "missing marker");
    }
    const updated = initial + "\nTest " + name;
    await replace(updated);
    if (name === "buddy") await page.keyboard.press("ControlOrMeta+s");
    else await save.click();
    await panel.getByText(/Saved. Applies/).waitFor();
    assert.equal(await readFile(join(prompts, name + ".md"), "utf8"), updated);
  }
  assert.match(buddy.readBuddyPrompt(), /Test buddy/);
  assert.match(buddy.readBuddyPrompt(), /Test classification/);
  assert.match(buddy.readOrganizerPrompt(), /Test profile-organizer/);
  let system;
  await assert.rejects(twin.answerTwin({}, {}, { complete: async prompt => { system = prompt; throw Error("captured"); } }), /captured/);
  assert.match(system, /Test digital-twin/);
  assert.doesNotMatch(system, /{{fixturePreviewPolicy}}/);
  const stale = await page.evaluate(async () => (await fetch("/__qff/prompts/buddy", {
    method: "PUT", headers: { "X-QFF-Editor": "1", "X-QFF-Revision": "old" }, body: "{{classification}}"
  })).status);
  assert.equal(stale, 409);
  assert.match(buddy.readBuddyPrompt(), /Test buddy/);
  console.log("PASS: four shared files, live prompt reload, invalid template, stale revision and file access checks");
} finally {
  await browser?.close();
  await server?.close();
  await rm(root, { recursive: true, force: true });
}
