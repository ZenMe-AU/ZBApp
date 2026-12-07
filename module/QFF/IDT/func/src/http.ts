/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
export class TwinError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
export const text = (value: unknown, max = 6000): value is string => typeof value === "string" && !!value.trim() && value.length <= max;
export function fixtureId(value: unknown) {
  if (!text(value, 120) || !/^[a-z0-9_-]+$/i.test(value)) throw new TwinError(400, "Choose a valid fixture identity.");
  return value;
}
export function fixtureMode(env = process.env) {
  if (env.QFF_FIXTURE_MODE !== "1" || env.WEBSITE_SITE_NAME) throw new TwinError(503, "Local fixture mode is required.");
}
export async function jsonBody(body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } } | null, limit: number, status = 502): Promise<unknown> {
  if (!body) throw new TwinError(status, "A JSON response or request body is required.");
  const reader = body.getReader(), chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) throw new TwinError(status, "The digital twin received an empty data chunk.");
      bytes += value.byteLength;
      if (bytes > limit) throw new TwinError(status === 400 ? 413 : status, "The digital twin request or response is too large. Start a new exploration or use a smaller source fixture.");
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof TwinError) throw error;
    throw new TwinError(status, "The digital twin received invalid JSON.");
  } finally { await reader.cancel().catch(() => {}); }
}
