/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("Identity Repository connection", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.resetModules(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  const health = (ok: (n: number) => boolean) => {
    let checks = 0;
    vi.stubGlobal("fetch", vi.fn((url: string) => url === "/api/v1/health" && ok(++checks)
      ? Promise.resolve(Response.json({ service: "Identity Repository" }))
      : Promise.reject(new TypeError("offline"))));
    return () => checks;
  };

  it("reports a failure and polls once per second until the backend returns", async () => {
    const checks = health(n => n === 3);
    const { api, monitorConnection } = await import("./api.ts");
    const changes = vi.fn();
    monitorConnection(changes);
    await vi.waitFor(() => expect(changes).toHaveBeenCalledWith("checking"));
    await expect(api("/profiles")).rejects.toThrow("Cannot connect to the Identity Repository backend");
    expect(checks()).toBe(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(checks()).toBe(3);
    expect(changes.mock.calls).toEqual([["checking"], ["connected"]]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(checks()).toBe(3);
  });

  it("stops after five retries and only checks again on request", async () => {
    const checks = health(n => n === 9);
    const { api, monitorConnection, retryConnection } = await import("./api.ts");
    const changes = vi.fn();
    monitorConnection(changes);
    await vi.waitFor(() => expect(changes).toHaveBeenCalledWith("checking"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(checks()).toBe(6);
    expect(changes).toHaveBeenLastCalledWith("retry");
    await expect(api("/profiles")).rejects.toThrow("Cannot connect");
    await vi.advanceTimersByTimeAsync(5000);
    expect(checks()).toBe(7);
    retryConnection();
    await vi.waitFor(() => expect(checks()).toBe(8));
    await vi.waitFor(() => expect(changes).toHaveBeenLastCalledWith("retry"));
    retryConnection();
    await vi.waitFor(() => expect(changes).toHaveBeenLastCalledWith("connected"));
    expect(checks()).toBe(9);
    await expect(api("/profiles")).rejects.toThrow("Cannot connect");
    await vi.advanceTimersByTimeAsync(5000);
    expect(checks()).toBe(15);
    expect(changes).toHaveBeenLastCalledWith("retry");
  });

  it("stays connected when a request fails but the health check passes", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(url === "/api/v1/health"
      ? Response.json({ service: "Identity Repository" })
      : new Response("", { status: 500 }))));
    const { api, monitorConnection } = await import("./api.ts");
    const changes = vi.fn();
    monitorConnection(changes);
    await expect(api("/profiles")).rejects.toMatchObject({ status: 0, message: expect.stringContaining("HTTP 500") });
    await vi.advanceTimersByTimeAsync(3000);
    expect(changes).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps a structured backend error separate from a connection failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "Local fixture mode is required." }, { status: 503 })));
    const { api } = await import("./api.ts");
    await expect(api("/profiles")).rejects.toMatchObject({ status: 503, message: "Local fixture mode is required." });
    expect(vi.getTimerCount()).toBe(0);
  });
});
