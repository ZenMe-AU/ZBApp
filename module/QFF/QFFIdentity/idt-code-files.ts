import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

// Development-only, read-only source viewer. Only these fixed files can be read.
export function idtCodeFiles(qffRoot: string): Plugin {
  const files: Record<string, string> = {
    guide: 'IDT/mcp/testing/README.md',
    mock: 'IDT/mcp/tests/flow.test.ts',
    fixture: 'IDT/mcp/tests/http-fixture.ts',
    benchmark: 'IDT/mcp/testing/compare-flows.ts',
    results: 'IDT/mcp/reports/flow-comparison.md',
    agent: 'IDT/mcp/agent.ts',
    preferences: 'IdentityRepository/mcp/tools/read/read-preferences.ts',
    schemas: 'IdentityRepository/mcp/schemas.ts',
  };
  return { name: 'idt-code-files', apply: 'serve', configureServer(server) {
    server.middlewares.use('/__idt-code', async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (req.method !== 'GET') { res.statusCode = 405; res.setHeader('Allow', 'GET'); res.end(JSON.stringify({ error: 'Read-only viewer.' })); return; }
      const key = new URL(req.url || '/', 'http://localhost').searchParams.get('file') ?? 'guide';
      if (!Object.hasOwn(files, key)) { res.statusCode = 404; res.end(JSON.stringify({ error: 'Unknown source file.' })); return; }
      try { res.end(JSON.stringify({ path: 'module/QFF/' + files[key], content: await readFile(resolve(qffRoot, files[key]), 'utf8') })); }
      catch { res.statusCode = 404; res.end(JSON.stringify({ error: 'This source file is unavailable.' })); }
    });
  } };
}
