import { idtCodeFiles } from "./idt-code-files.ts";
/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { promptFiles } from "./prompt-files.ts";
import { join } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [promptFiles(join(import.meta.dirname, "prompts")), idtCodeFiles(join(import.meta.dirname, ".."))],
  server: {
    host: "127.0.0.1", port: 5181, strictPort: true,
    proxy: {
      "/idt-api": { target: process.env.QFF_IDT_API_URL ?? "http://127.0.0.1:7183", changeOrigin: true, rewrite: path => path.replace(/^\/idt-api/, "/api") },
      "/api": { target: process.env.QFF_IDENTITY_API_URL ?? "http://127.0.0.1:7181", changeOrigin: true },
    },
  },
});
