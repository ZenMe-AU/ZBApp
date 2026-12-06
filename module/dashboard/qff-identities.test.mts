/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { afterEach, expect, test, vi } from "vitest";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadRuntimeSettings } from "./agentChat.llm.mjs";
import { configuredIdentityIds, loadQffIdentities } from "./qff-identities.mjs";

const snapshot = (id: string, name = `Synthetic ${id}`) => ({
  revision: '"preferences-1"', identity_revision: '"identity-1"', profile_revision: '"profile-1"',
  profile: {
    identity: { identity_id: id, name, summary: `Private source for ${id}` },
    properties: { identity_id: id, preferences: [{ preference_id: "test-preference", kind: "interest", keyword: "Walks", definition: "Likes walks", personas: [{ persona: "", affinity: -0.5 }] }] },
    relations: { identity_id: id, relations: [] },
  },
});
const responseFor = (id: string) => Response.json(snapshot(id));
afterEach(() => vi.restoreAllMocks());

test("uses settings Values with environment overrides and preserves all four configured IDs in order", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "dashboard-qff-settings-"));
  try {
    const file = path.join(directory, "local.settings.json");
    await writeFile(file, JSON.stringify({ Values: { AGENTS: "DM,ET,MR,AP", LLM_API_KEY: "private-setting" } }));
    expect(configuredIdentityIds(loadRuntimeSettings({}, file))).toEqual(["DM", "ET", "MR", "AP"]);
    expect(configuredIdentityIds(loadRuntimeSettings({ AGENTS: " AP, DM " }, file))).toEqual(["AP", "DM"]);
    expect(() => configuredIdentityIds(loadRuntimeSettings({ AGENTS: "" }, file))).toThrow(/Set AGENTS/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test.each([undefined, "", " ", "DM,", "DM,,AP", "../DM", "DM/AP", "DM?secret", "DM,ET,MR,AP,SC"])(
  "rejects missing or unsafe/oversized selection %s before HTTP requests", async AGENTS => {
    const fetchFn = vi.fn();
    await expect(loadQffIdentities({ AGENTS }, fetchFn)).rejects.toThrow(/Set AGENTS/);
    expect(fetchFn).not.toHaveBeenCalled();
  },
);

test("rejects duplicate IDs and accepts UUID-shaped IDs without case-folding identity keys", () => {
  expect(() => configuredIdentityIds({ AGENTS: "DM, DM" })).toThrow(/duplicate/);
  expect(configuredIdentityIds({ AGENTS: "6f1c2a4e-0000-4000-8000-000000000001,DM,dm" })).toEqual([
    "6f1c2a4e-0000-4000-8000-000000000001", "DM", "dm",
  ]);
});

test("HTTP integration fetches only configured profiles and retains their own source data", async () => {
  const requests: string[] = [];
  const available = new Set(["DM", "ET", "MR", "AP", "SC", "LO"]);
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    const id = request.url?.split("/").at(-1) ?? "";
    if (!available.has(id)) { response.writeHead(404).end(); return; }
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(snapshot(id)));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address");
    const loaded = await loadQffIdentities({ AGENTS: "DM,ET,MR,AP", QFF_IDENTITY_API_URL: `http://127.0.0.1:${address.port}` });
    expect(loaded.map(row => row.identityId)).toEqual(["DM", "ET", "MR", "AP"]);
    expect(requests.sort()).toEqual(["AP", "DM", "ET", "MR"].map(id => `GET /api/v1/profiles/${id}`));
    for (const row of loaded) {
      expect(row.snapshot).toEqual(snapshot(row.identityId));
      expect(row.displayName).toBe(`Synthetic ${row.identityId}`);
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("refresh reads new data; duplicate names remain distinct and unnamed profiles use their ID", async () => {
  let name = "Same name";
  const fetchFn = vi.fn(async (url: URL) => {
    const id = url.pathname.split("/").at(-1)!;
    const value = snapshot(id, name);
    if (id === "MR") delete value.profile.identity.name;
    return Response.json(value);
  });
  const first = await loadQffIdentities({ AGENTS: "DM,ET,MR" }, fetchFn);
  expect(first.map(row => row.displayName)).toEqual(["Same name", "Same name", "MR"]);
  name = "Changed name";
  const second = await loadQffIdentities({ AGENTS: "DM" }, fetchFn);
  expect(second[0].displayName).toBe("Changed name");
  expect(first[0].displayName).toBe("Same name");
});

test("accepts minimal profiles and excludes optional scripted test context from the snapshot", async () => {
  const value = snapshot("DM");
  value.profile.properties.preferences = [];
  const fetchFn = vi.fn().mockResolvedValue(Response.json({ ...value, profile: { ...value.profile, personas: { script: "Do not include" } } }));
  const [loaded] = await loadQffIdentities({ AGENTS: "DM", LLM_API_KEY: "private-setting" }, fetchFn);
  expect(loaded.snapshot).toEqual(value);
  expect(fetchFn.mock.calls[0][1]).toMatchObject({ method: "GET", redirect: "error", headers: { Accept: "application/json" } });
  expect(fetchFn.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  expect(JSON.stringify(fetchFn.mock.calls)).not.toContain("private-setting");
});

test.each(["identity", "properties", "relations"])("rejects mismatched ownership in %s", async key => {
  const value = snapshot("DM");
  value.profile[key].identity_id = "ET";
  await expect(loadQffIdentities({ AGENTS: "DM" }, vi.fn().mockResolvedValue(Response.json(value)))).rejects.toThrow(/mismatched profile for DM/);
});

test.each([
  {},
  { ...snapshot("DM"), revision: "" },
  { ...snapshot("DM"), profile: { ...snapshot("DM").profile, properties: { identity_id: "DM", preferences: "invalid" } } },
  { ...snapshot("DM"), profile: { ...snapshot("DM").profile, identity: { identity_id: "DM", name: 42 } } },
])("rejects malformed profile data", async value => {
  await expect(loadQffIdentities({ AGENTS: "DM" }, vi.fn().mockResolvedValue(Response.json(value)))).rejects.toThrow(/invalid or mismatched/);
});

test.each([404, 503])("fails the entire selection on HTTP %s without exposing upstream content", async status => {
  const fetchFn = vi.fn(async (url: URL) => url.pathname.endsWith("/ET")
    ? new Response("private-upstream-detail", { status }) : responseFor("DM"));
  await expect(loadQffIdentities({ AGENTS: "DM,ET" }, fetchFn)).rejects.toThrow(status === 404 ? /ET was not found/ : /ET \(HTTP 503\)/);
});

test("network and JSON errors are sanitized and a later explicit retry can succeed", async () => {
  const fetchFn = vi.fn()
    .mockRejectedValueOnce(new Error("private-connection-detail"))
    .mockResolvedValueOnce(new Response("private-invalid-json"))
    .mockResolvedValueOnce(responseFor("DM"));
  await expect(loadQffIdentities({ AGENTS: "DM" }, fetchFn)).rejects.toThrow("Could not load QFF identity DM. Check IdentityRepository connectivity and retry.");
  await expect(loadQffIdentities({ AGENTS: "DM" }, fetchFn)).rejects.toThrow("Could not read QFF identity DM. The response was invalid or interrupted; retry.");
  expect((await loadQffIdentities({ AGENTS: "DM" }, fetchFn))[0].identityId).toBe("DM");
  expect(fetchFn).toHaveBeenCalledTimes(3);
});

test("applies a request deadline and surfaces cancellation without retry or fallback", async () => {
  const controller = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
  const fetchFn = vi.fn((_url, options: RequestInit) => new Promise<Response>((_resolve, reject) => {
    options.signal!.addEventListener("abort", () => reject(options.signal!.reason), { once: true });
  }));
  const result = expect(loadQffIdentities({ AGENTS: "DM" }, fetchFn)).rejects.toThrow(/connectivity and retry/);
  controller.abort();
  await result;
  expect(timeout).toHaveBeenCalledWith(5000);
  expect(fetchFn).toHaveBeenCalledTimes(1);
});

test.each(["invalid", "file:///tmp/private", "https://user:secret@example.test", "http://localhost:7181/api", "http://localhost:7181/?key=secret"])(
  "rejects invalid base URLs without echoing credentials", async QFF_IDENTITY_API_URL => {
    const fetchFn = vi.fn();
    await expect(loadQffIdentities({ AGENTS: "DM", QFF_IDENTITY_API_URL }, fetchFn)).rejects.toThrow(
      "QFF_IDENTITY_API_URL must be an HTTP(S) origin without credentials, a path, query, or fragment.",
    );
    expect(fetchFn).not.toHaveBeenCalled();
  },
);
