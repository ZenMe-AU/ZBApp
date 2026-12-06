/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { loadRuntimeSettings } from "./agentChat.llm.mjs";
import { loadQffIdentities } from "./qff-identities.mjs";

try {
  const identities = await loadQffIdentities(loadRuntimeSettings());
  console.log(`PASS: loaded ${identities.length} configured QFF identities in order.`);
  for (const { identityId, displayName } of identities) console.log(`${identityId}: ${displayName}`);
  console.log("Read-only check: no Quest profiles, memories, or agent runs were created.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not check configured QFF identities.");
  process.exitCode = 1;
}
