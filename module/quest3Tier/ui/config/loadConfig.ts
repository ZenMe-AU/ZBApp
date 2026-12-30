/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

let config: Record<string, string> | null = null;

export async function loadConfig() {
  if (config) return config;
  const response = await fetch("/env.json");
  if (!response.ok) throw new Error("Failed to load runtime config");
  config = await response.json();
  return config;
}

export function getConfig(key: string) {
  if (!config) throw new Error("Config not loaded yet. Call loadConfig() first.");
  if (!(key in config)) throw new Error(`Config key "${key}" not found`);
  return config[key];
}
