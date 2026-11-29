/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

export class ApiError extends Error {
  status: number;
  fields?: Record<string, string>;
  constructor(status: number, message: string, fields?: Record<string, string>) { super(message); this.status = status; this.fields = fields; }
}

export const connectionError = "Cannot connect to the Identity Repository backend.";
type ConnectionStatus = "checking" | "retry" | "connected";
// Only a health check result changes the connection state, so a failed request against a healthy backend cannot flip it.
let offline = false;
let attempts = 0;
let inFlight: Promise<boolean> | undefined;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let onConnectionChange: (status: ConnectionStatus) => void = () => {};

function scheduleCheck() {
  if (pollTimer === undefined) pollTimer = setTimeout(() => { pollTimer = undefined; attempts++; void checkConnection(); }, 1000);
}

async function healthy() {
  try {
    const response = await fetch("/api/v1/health", { signal: AbortSignal.timeout(5000), cache: "no-store" });
    const data = await response.json();
    return response.ok && data?.service === "Identity Repository";
  }
  catch { return false; }
}

function checkConnection(): Promise<boolean> {
  return inFlight ??= healthy().then((ok) => {
    inFlight = undefined;
    if (ok) {
      clearTimeout(pollTimer); pollTimer = undefined; attempts = 0;
      if (offline) { offline = false; onConnectionChange("connected"); }
    }
    else {
      if (!offline) { offline = true; attempts = 0; onConnectionChange("checking"); }
      if (attempts < 5) scheduleCheck(); else onConnectionChange("retry");
    }
    return ok;
  });
}

export function monitorConnection(onChange: (status: ConnectionStatus) => void) {
  onConnectionChange = onChange;
  void checkConnection();
}

export function retryConnection() {
  if (!offline || inFlight) return;
  onConnectionChange("checking");
  void checkConnection();
}

async function requestFailed(status?: number) {
  return await checkConnection()
    ? new ApiError(0, `The Identity Repository couldn't complete the request${status ? ` (HTTP ${status})` : ""}. Please try again.`)
    : new ApiError(0, connectionError);
}

export async function api<T>(path: string, method = "GET", body?: unknown, revision?: string, timeoutMs = 15000): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(revision ? { "If-Match": revision } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  }
  catch {
    throw await requestFailed();
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!data && response.status >= 500) throw await requestFailed(response.status);
  if (!response.ok) throw new ApiError(response.status, data?.error ?? "Your changes couldn't be saved. Please try again.", data?.fields);
  if (!data) throw new ApiError(0, "Your profile returned an unreadable response. Please try again.");
  return data as T;
}
