/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const root = import.meta.dirname;
const windows = process.platform === "win32";
const children = new Set();
const url = port => `http://127.0.0.1:${port}`;
let stopping = false;

function stop(error) {
  if (stopping) return;
  stopping = true;
  if (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
  for (const child of children) {
    if (!child.pid) continue;
    if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
    else {
      try { process.kill(-child.pid, "SIGTERM"); }
      catch (e) { if (e.code !== "ESRCH") console.error(e.message); }
    }
  }
}
process.once("SIGINT", () => stop());
process.once("SIGTERM", () => stop());

function launch(name, cwd, args) {
  const child = windows
    ? spawn("cmd.exe", ["/d", "/c", "pnpm", ...args], { cwd, stdio: "inherit" })
    : spawn("pnpm", args, { cwd, stdio: "inherit", detached: true });
  children.add(child);
  child.once("error", stop);
  child.once("exit", code => {
    children.delete(child);
    stop(new Error(`${name} stopped (exit ${code}). Check the terminal output above.`));
  });
}

async function ready([name, port, folder, page]) {
  const path = folder && !page ? "/api/v1/health" : "/";
  try {
    const response = await fetch(url(port) + path, { signal: AbortSignal.timeout(2000), redirect: "error" });
    if (!folder) return response.headers.get("server")?.startsWith(name + "/") ?? false;
    if (!response.ok) return false;
    return path === "/" ? (await response.text()).includes(name + "</title>") : (await response.json()).service === name;
  } catch (error) {
    if (error.cause?.code === "ECONNREFUSED") return null;
    return false;
  }
}

async function ensure(services, cwd, args) {
  const states = await Promise.all(services.map(ready));
  if (stopping) return;
  const name = services.map(([name]) => name).join(", ");
  if (states.every(Boolean)) return console.log("Reusing", name);
  if (states.some(state => state !== null)) {
    throw new Error(`Check ${name} on ports ${services.map(s => s[1]).join(", ")}. A port is busy or the service is unhealthy.`);
  }
  if (args[0] === "start" && !existsSync(join(cwd, "local.settings.json")) && !process.env.QFF_FIXTURE_MODE)
    throw new Error(`Configure ${join(cwd, "local.settings.json")} using the adjacent example file.`);
  console.log("Starting", name);
  launch(name, cwd, args);
  const deadline = Date.now() + 120000;
  while (!stopping && Date.now() < deadline) {
    await delay(500);
    if ((await Promise.all(services.map(ready))).every(Boolean)) return true;
  }
  if (!stopping) throw new Error(`Timed out starting ${name}.`);
}

const apis = [
  ["QFF Repository", 7182, "QFFRepository"],
  ["Identity Repository", 7181, "IdentityRepository"],
  ["IDT", 7183, "IDT/func"],
  ["QFF Matcher", 7192, "QFFMatcher/func"],
  ["QFF Expert", 7191, "QFFExpert/func"],
];
const pages = [["QFFIdentity", 5181, "QFFIdentity", true], ["QFF Expert", 5191, "QFFExpert/ui", true]];

try {
  await ensure([["Azurite-Blob", 10000], ["Azurite-Queue", 10001], ["Azurite-Table", 10002]],
    join(root, "../.."), ["exec", "azurite", "--silent", "--location", join(tmpdir(), "qff-azurite"), "--skipApiVersionCheck"]);
  let repositoryStarted = false;
  for (const service of [...apis, ...pages]) {
    if (stopping) break;
    const started = await ensure([service], join(root, service[2]), [service[3] ? "dev" : "start"]);
    if (!stopping && service[2] === "QFFRepository") repositoryStarted = started;
    if (!stopping && service[2] === "IdentityRepository") {
      const settings = join(root, service[2], "local.settings.json");
      const sync = process.env.QFF_INDEX_SYNC_ENABLED ?? (existsSync(settings)
        ? JSON.parse(readFileSync(settings, "utf8")).Values.QFF_INDEX_SYNC_ENABLED : "0");
      if (sync === "1" && repositoryStarted) {
        const worker = join(root, "SemanticDerivation");
        if (!existsSync(join(worker, "local.settings.json")) && !process.env.EMBEDDING_BASE_URL)
          throw new Error("Configure SemanticDerivation/local.settings.json for index refresh.");
        launch("Semantic Derivation", worker, ["start"]);
      } else if (sync === "1") console.log("Reusing repository. Check SemanticDerivation is running separately.");
      else console.warn("Index refresh disabled. Check QFF_INDEX_SYNC_ENABLED.");
    }
  }
  if (!stopping) {
    console.log("\nQFF Demo HTTP services ready (AI access not tested)\n");
    for (const [name, port] of pages) console.log(name.padEnd(22), url(port));
    console.log("\nAPI health checks");
    for (const [name, port] of apis) console.log(name.padEnd(22), url(port) + "/api/v1/health");
    console.log();
  }
  if (!stopping) for (const [, port] of pages) {
    const [command, ...args] = windows ? ["cmd.exe", "/c", "start", ""] : [process.platform === "darwin" ? "open" : "xdg-open"];
    const browser = spawn(command, [...args, url(port)], { stdio: "ignore", detached: true });
    browser.on("error", () => console.warn("Open", url(port), "in your browser."));
    browser.unref();
  }
} catch (error) { stop(error); }
