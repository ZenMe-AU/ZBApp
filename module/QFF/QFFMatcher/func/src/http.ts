/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { MatcherError } from "./contracts.ts";
export async function jsonBody(body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } } | null, limit: number, status = 502): Promise<unknown> {
  if (!body) throw new MatcherError(status, "A JSON response or request body is required.");
  const reader = body.getReader(), chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) throw new MatcherError(status, "The Matcher received an empty data chunk.");
      bytes += value.byteLength;
      if (bytes > limit) throw new MatcherError(status === 400 ? 413 : status, "The Matcher request or response is too large. Start a new exploration or use a smaller source fixture.");
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof MatcherError) throw error;
    throw new MatcherError(status, "The Matcher received invalid JSON.");
  } finally { await reader.cancel().catch(() => {}); }
}
