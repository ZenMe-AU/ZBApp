/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import type { CandidateSnapshot, MatchingRequest, MatchingResult } from "./contracts.ts";
import { matchConditions } from "./conditions.ts";

export interface MatchingProvider { complete(system: string, input: unknown): Promise<unknown> }

export async function matchCandidates(snapshot: CandidateSnapshot, request: MatchingRequest, provider: MatchingProvider): Promise<MatchingResult> {
  // Research shares Expert's preference plan and gates, without a numeric optional-preference cutoff.
  const result = await matchConditions(snapshot, request.criteria, provider, { threshold: 0, requiredWeight: 1, optionalWeight: 1 });
  // Keep the existing categorical Research contract; percentages remain an Expert setting.
  delete result.plan;
  for (const row of [...result.matches, ...result.non_matches, ...result.insufficient_info]) delete row.evaluation;
  return result;
}
