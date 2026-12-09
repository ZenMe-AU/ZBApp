/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { ExpertError } from "./contracts.ts";
export async function jsonBody(body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } } | null, limit: number, status = 502): Promise<unknown> {
  if (!body) throw new ExpertError(status, "A JSON response or request body is required.");
  const reader = body.getReader(), chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) throw new ExpertError(status, "Expert received an empty data chunk.");
      bytes += value.byteLength;
      if (bytes > limit) throw new ExpertError(status === 400 ? 413 : status, "Expert request or response is too large. Use a smaller request.");
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof ExpertError) throw error;
    throw new ExpertError(status, "Expert received invalid JSON.");
  } finally { await reader.cancel().catch(() => {}); }
}
