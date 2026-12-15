import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile, lstat } from "node:fs/promises";
import { join } from "node:path";
import type { Plugin } from "vite";

const markers = new Map([
  ["buddy", "{{classification}}"], ["classification", ""],
  ["profile-organizer", "{{classification}}"], ["digital-twin", "{{fixturePreviewPolicy}}"]
]);
const limit = 128 * 1024;
const revision = (text: string) => createHash("sha256").update(text).digest("hex");

// Local development only. No file management route on the deployed identity or IDT service.
export function promptFiles(directory: string): Plugin {
  const saving = new Set<string>();
  return {
    name: "qff-local-prompts", apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__qff/prompts", async (req, res) => {
        const name = req.url?.slice(1) ?? "";
        const marker = markers.get(name);
        const host = req.headers.host ?? "";
        const send = (status: number, body: object = {}) => {
          res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
          res.end(JSON.stringify(body));
        };
        if (marker === undefined) return send(404);
        if (req.socket.remoteAddress !== "127.0.0.1" || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)
          || req.headers["x-qff-editor"] !== "1" || (req.headers.origin && req.headers.origin !== "http://" + host)) return send(403);
        const path = join(directory, name + ".md");
        try {
          if (!(await lstat(path)).isFile()) return send(403);
          if (req.method === "PUT") {
            if (req.headers.origin !== "http://" + host) return send(403);
            let text = "";
            req.setEncoding("utf8");
            for await (const chunk of req) {
              text += chunk;
              if (Buffer.byteLength(text) > limit) return send(413);
            }
            if (!text.trim() || text.includes("\0") || (marker && text.split(marker).length !== 2)) return send(422, { marker });
            if (saving.has(name)) return send(409);
            saving.add(name);
            const temp = path + "." + randomUUID() + ".tmp";
            try {
              await writeFile(temp, text, { flag: "wx" });
              if (revision(await readFile(path, "utf8")) !== req.headers["x-qff-revision"]) return send(409);
              await rename(temp, path);
            } finally {
              saving.delete(name);
              await rm(temp, { force: true });
            }
          } else if (req.method !== "GET") return send(405);
          const text = await readFile(path, "utf8");
          send(200, { text, revision: revision(text) });
        } catch { send(500); }
      });
    }
  };
}
