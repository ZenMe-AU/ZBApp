/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { getConfig, loadConfig } from "../config/loadConfig";
import type { Profile } from "../types/interfaces";
import { jwtFetch } from "./jwtFetch";

export async function getProfileList(): Promise<Profile[]> {
  await loadConfig();
  const response = await jwtFetch(`${getConfig("PROFILE_DOMAIN")}/profile`);
  if (!response.ok) throw new Error("Failed to fetch profile list");
  const data = await response.json();
  return data.return.profile;
}
