export class ApiError extends Error { status: number; constructor(status: number) { super(`Service request failed (${status}).`); this.status = status; } }
export async function boundedJson(response: Response, limit = 32 * 1024 * 1024) {
  if (!response.body) throw new Error('Empty response.');
  const reader = response.body.getReader(), chunks: Uint8Array[] = []; let count = 0;
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; count += value.length; if (count > limit) throw new Error('Response too large.'); chunks.push(value); } return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  finally { await reader.cancel().catch(() => {}); }
}
export function client(origin: string, fetchFn: typeof fetch = fetch) {
  const base = new URL(origin);
  if (!['http:', 'https:'].includes(base.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.username || base.password || base.search || base.hash) throw new Error('Fixture service URLs must use loopback.');
  return async (path: string, body?: unknown) => {
    const response = await fetchFn(new URL(path, base), { method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(30000), headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (!response.ok) { await response.body?.cancel(); throw new ApiError(response.status); }
    return boundedJson(response);
  };
}
