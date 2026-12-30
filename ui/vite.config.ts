/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import federation from "@originjs/vite-plugin-federation";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, type Plugin } from "vite";
import devToolsJson from "vite-plugin-devtools-json";

export default defineConfig(() => {
  const remotes = {
    quest3TierRemote: process.env.VITE_QUEST3TIER_REMOTE_URL ?? "http://localhost:5183/assets/remoteEntry.js",
    quest3TierCqrsRemote: process.env.VITE_QUEST3TIER_CQRS_REMOTE_URL ?? "http://localhost:5184/assets/remoteEntry.js",
    quest5TierRemote: process.env.VITE_QUEST5TIER_REMOTE_URL ?? "http://localhost:5185/assets/remoteEntry.js",
    quest5TierEgRemote: process.env.VITE_QUEST5TIEREG_REMOTE_URL ?? "http://localhost:5186/assets/remoteEntry.js",
    accessManagerRemote: process.env.VITE_ACCESS_MANAGER_REMOTE_URL ?? "http://localhost:5187/assets/remoteEntry.js",
  };
  const mfPlugin = federation({
    name: "uiHost",
    remotes,
    shared: ["react", "react-dom", "react-router", "react-router-dom"],
  });
  mfPlugin.applyToEnvironment = (environment) => environment.name === "client";
  const remoteNames = Object.keys(remotes);
  const ssrRemoteExternals: Plugin = {
    name: "ssr-remote-externals",
    applyToEnvironment: (environment) => environment.name === "ssr",
    resolveId(source) {
      if (remoteNames.some((name) => source.startsWith(`${name}/`))) {
        return { id: source, external: true };
      }
    },
  };

  return {
    plugins: [mfPlugin, ssrRemoteExternals, reactRouter(), devToolsJson()],
    build: {
      target: "esnext",
    },
    server: {
      port: 5173,
      strictPort: true,
    },
  };
});
