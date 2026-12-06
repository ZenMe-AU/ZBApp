import { afterEach, expect, test, vi } from "vitest";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadQffIdentities } from "./qff-identities.mjs";
import { qffCards, qffPersona, readRunIdentities, saveRunIdentities } from "./qff-agent-context.mjs";

const source = (id: string) => ({ revision: "r1", identity_revision: "i1", profile_revision: "p1", profile: {
  identity: { identity_id: id, name: "Same name", summary: `Only ${id} knows this`, personas: [{ name: "Work", description: "Calm" }], buddy_contact_updates: { secret: "metadata" } },
  properties: { identity_id: id, preferences: [
    { preference_id: "p1", keyword: "Quiet", definition: "Quiet places", kind: "boundary", personas: [{ persona: "Work", affinity: -0.7 }] },
    { preference_id: "old", keyword: "Old preference", superseded_by: "p1" },
  ] }, relations: { identity_id: id, relations: [{ target: "ET", restriction: "Keep work details private" }] },
} });
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

test("keeps contexts, signed affinities and boundaries; omits superseded preferences and Buddy approval metadata", async () => {
  const identities = await loadQffIdentities({ AGENTS: "DM,ET" }, async url => Response.json(source(new URL(url.toString()).pathname.split("/").at(-1)!)));
  const persona = qffPersona(identities[0]);
  for (const text of ["Only DM knows this", "Calm", "-0.7", "boundary", "Keep work details private"]) expect(persona).toContain(text);
  for (const text of ["Only ET knows this", "Old preference", "buddy_contact_updates", "metadata"]) expect(persona).not.toContain(text);
  expect(qffCards(identities)).toEqual([
    { identityId: "DM", displayName: "Same name", role: "agent" },
    { identityId: "ET", displayName: "Same name", role: "agent" },
  ]);
});

test("run evidence is immutable, private, validated and independent from later QFF edits", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "qff-snapshot-"));
  try {
    const identities = await loadQffIdentities({ AGENTS: "DM,ET" }, async url => Response.json(source(new URL(url.toString()).pathname.split("/").at(-1)!)));
    const run = "2026-11-30T01-00-00Z_qff-test.chat.md";
    await saveRunIdentities(directory, run, identities);
    identities[0].snapshot.profile.identity.name = "Renamed";
    expect((await readRunIdentities(directory, run))![0].displayName).toBe("Same name");
    await expect(saveRunIdentities(directory, run, identities)).rejects.toMatchObject({ code: "EEXIST" });
    const file = path.join(directory, run.replace(".chat.md", ".identities.json"));
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    const saved = JSON.parse(await readFile(file, "utf8"));
    saved.identities[0].snapshot.profile.identity.identity_id = "ET";
    await writeFile(file, JSON.stringify(saved));
    await expect(readRunIdentities(directory, run)).rejects.toThrow(/mismatched/);
    await expect(readRunIdentities(directory, "missing_qff-new.chat.md")).rejects.toThrow(/no legacy persona/);
    expect(await readRunIdentities(directory, "legacy.chat.md")).toBeUndefined();
    await expect(readRunIdentities(directory, "../escape.chat.md")).rejects.toThrow(/Invalid run ID/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("agents with duplicate display names have separate ID-based memories, without reading legacy names", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "qff-memory-"));
  vi.stubEnv("DASHBOARD_RUNTIME_DIR", directory);
  vi.stubEnv("LLM_PROVIDER", "claude");
  try {
    const { loadAgent, writeMemory } = await import("./agentChat.setup.mjs");
    const identities = await loadQffIdentities({ AGENTS: "DM,ET" }, async url => Response.json(source(new URL(url.toString()).pathname.split("/").at(-1)!)));
    const dm = await loadAgent(identities[0], ["DM", "ET"]);
    const et = await loadAgent(identities[1], ["DM", "ET"]);
    expect(dm.questionAngle).not.toBe(et.questionAngle);
    expect(dm.memory).toEqual({ ET: "" });
    expect(et.memory).toEqual({ DM: "" });
    await writeMemory(dm.memoryDirectory, dm.name, { ET: "Verified ET fact" });
    expect((await loadAgent(identities[0], ["DM", "ET"])).memory.ET).toBe("Verified ET fact");
    expect((await loadAgent(identities[1], ["DM", "ET"])).memory.DM).toBe("");
    expect(dm.memoryDirectory).toBe(path.join(directory, "participants", "DM", "memory"));
    expect(dm.persona).not.toContain("Only ET knows this");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("Referee reads only the selected QFF actors' memories and excludes private source files from code search", async () => {
  const { mkdir } = await import("node:fs/promises");
  const { createRefereeContextBuilder } = await import("./agentChat.referee-context.mjs");
  const directory = await mkdtemp(path.join(tmpdir(), "qff-referee-"));
  try {
    for (const folder of ["participants/DM/memory", "participants/ET/memory", "Mike", "Identity/Other"]) await mkdir(path.join(directory, folder), { recursive: true });
    await writeFile(path.join(directory, "participants/DM/memory/ET.md"), "private selected memory");
    await writeFile(path.join(directory, "participants/ET/memory/DM.md"), "private unrelated memory");
    await writeFile(path.join(directory, "Mike/Mike.agent.md"), "private legacy persona");
    await writeFile(path.join(directory, "Identity/Other/other.json"), '{"private":"unrelated identity"}');
    const readApi = vi.fn(async () => []);
    const build = createRefereeContextBuilder({ dashboardDir: directory, repositoryDir: directory, actors: ["DM"], memoryRoot: path.join(directory, "participants"), activity: { listByRun: async () => [], listRuns: async () => [] }, readApi });
    const context = await build({ runId: "run", question: "private", apiRequests: [{ actor: "DM", path: "/questions" }] });
    expect(context.memories.map(memory => memory.owner)).toEqual(["DM"]);
    expect(context.repository).toEqual([]);
    expect(readApi).toHaveBeenCalledWith("DM", "/questions");
    await expect(build({ runId: "run", question: "private", apiRequests: [{ actor: "ET", path: "/questions" }] })).rejects.toThrow(/Unknown API actor/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
