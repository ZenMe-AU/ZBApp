// Compare a workstation with the shared demo without printing credentials.
import { constants, copyFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const root = import.meta.dirname;
const revision = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" });
if (!revision.status) console.log("Git", revision.stdout.trim());
const live = process.argv.includes("--live");
function problem(message) {
  console.error(message);
  process.exitCode = 1;
}
console.log("Node", process.version, process.platform, process.arch);
if (!process.version.startsWith("v24.")) problem("Use Node 24 (reference v24.20.0).");
for (const [tool, version] of [["pnpm", "11.22.0"], ["func", "4.15.1"]]) {
  const result = spawnSync(tool, ["--version"], { encoding: "utf8", shell: process.platform === "win32" });
  const actual = result.stdout?.trim();
  console.log(tool, actual || "missing");
  if (actual !== version) problem("Reference version for " + tool + " is " + version);
}
const defaults = { MATCHER_DEFAULT_THRESHOLD: "80", MATCHER_REQUIRED_WEIGHT: "1",
  MATCHER_OPTIONAL_WEIGHT: "1", QFF_REPOSITORY_API_URL: "http://127.0.0.1:7182" };
const configs = new Map();
for (const folder of ["IdentityRepository", "QFFRepository", "IDT/func", "QFFExpert/func", "QFFMatcher/func", "SemanticDerivation"]) {
  const file = join(root, folder, "local.settings.json");
  if (process.argv.includes("--init") && !existsSync(file)) {
    copyFileSync(file + ".example", file, constants.COPYFILE_EXCL);
    console.log("Created", folder + "/local.settings.json");
  }
  try {
    const expected = JSON.parse(readFileSync(file + ".example", "utf8")).Values;
    const values = JSON.parse(readFileSync(file, "utf8")).Values;
    const config = { ...values, ...process.env };
    configs.set(folder, config);
    for (const [key, value] of Object.entries(expected)) {
      if (key.endsWith("API_KEY")) {
        if (key !== "EMBEDDING_API_KEY" && !config[key]?.trim()) problem(folder + " missing " + key);
      } else if ((config[key] ?? defaults[key] ?? "") !== value) problem(folder + " differs in " + key);
    }
    for (const key of ["QFF_DATASET_PATH", "QFF_IDENTITY_ROOT", "QFF_INDEX_CHANGES_PATH", "WEBSITE_SITE_NAME"]) if (config[key]) problem(folder + " overrides " + key);
  } catch { problem(folder + " missing or invalid local.settings.json. Use --init for missing files."); }
}
const profiles = readdirSync(join(root, "Identities")).filter(id => existsSync(join(root, "Identities", id, id + "-identity.json")));
console.log("Identity profiles", profiles.length);
if (profiles.length !== 19) problem("Expected 19 demo profiles.");
const seed = join(root, "QFFRepository", "demo-lancedb");
if (!existsSync(join(seed, "expert_configurations.lance")) ||
    !readdirSync(seed).some(name => name.startsWith("identity_embeddings_")))
  problem("Missing shared LanceDB snapshot in QFFRepository/demo-lancedb.");
const data = join(root, "QFFRepository", ".data");
console.log(existsSync(data) && readdirSync(data).length ? "Existing local database retained. Seed data may differ." : "New database will use demo-lancedb.");
if (!live) console.log("AI access untested. Use --live for synthetic provider checks.");
else if (process.exitCode) problem("Resolve settings differences before live checks.");
else {
  for (const [folder, config] of configs) {
    const key = { IdentityRepository: "LLM_API_KEY", "IDT/func": "IDT_LLM_API_KEY", "QFFMatcher/func": "MATCHER_LLM_API_KEY" }[folder];
    if (key) {
      const prefix = key.slice(0, -"API_KEY".length);
      try {
        const response = await fetch(config[prefix + "BASE_URL"] + "/chat/completions", {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(60000),
          headers: { Authorization: "Bearer " + config[key], "Content-Type": "application/json" },
          body: JSON.stringify({ model: config[prefix + "MODEL"], messages: [{ role: "user", content: "Reply OK" }], max_tokens: 64 }),
        });
        if (!response.ok || !(await response.json()).choices?.[0]?.message?.content) problem(folder + " check failed, HTTP " + response.status);
        else console.log(folder, "chat OK");
      } catch { problem(folder + " chat connection failed."); }
    }
    if (["SemanticDerivation", "QFFMatcher/func"].includes(folder)) {
      try {
        const { embeddingProvider } = await import("./SemanticDerivation/src/provider.ts");
        const [vector] = await (await embeddingProvider(config)).embed(["QFF demo check"]);
        console.log(folder, "embedding dimensions", vector.length);
      } catch (error) { problem(folder + " embedding failed. Check dependencies and Azure access. " + (error.reason ?? "")); }
    }
  }
}
