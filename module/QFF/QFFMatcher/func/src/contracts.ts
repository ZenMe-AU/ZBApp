/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import type { ConditionPlan, Evaluation } from './conditions.ts';
export interface MatchingRequest { criteria: string; evaluation_mode?: 'conditions'; record_missing_info?: boolean; match_threshold?: number }
export interface MatchingSource {
  source_id: string;
  kind: "identity" | "preference" | "relation";
  text: string;
}
export interface MatchingCandidate {
  identity_id: string;
  display_name: string;
  profile_revision: string;
  sources: MatchingSource[];
  existing_questions?: string[];
}
export interface CandidateSnapshot {
  candidates: MatchingCandidate[];
  errors: { identity_id: string; message: string }[];
  total_identities: number;
}
export interface MatchEvidence { source_id: string; quote: string }
export interface MatchAssessment {
  evaluation?: Evaluation;
  identity_id: string;
  display_name: string;
  profile_revision: string;
  status: "match" | "no_match" | "insufficient_info";
  summary: string;
  evidence: MatchEvidence[];
  unknowns: string[];
}
export interface MatchingResult {
  plan?: ConditionPlan;
  metrics?: Record<string, number>;
  warnings?: string[];
  request_id: string;
  criteria: string;
  created_at: string;
  total_identities: number;
  evaluated_identities: number;
  complete: boolean;
  matches: MatchAssessment[];
  non_matches: MatchAssessment[];
  insufficient_info: MatchAssessment[];
  errors: { identity_id: string; message: string }[];
}

export class MatcherError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
export const text = (value: unknown): value is string => typeof value === "string" && !!value.trim();
export const fixtureId = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9_-]{1,120}$/i.test(value);

export function parseMatchingRequest(value: unknown): MatchingRequest {
  if (!record(value) || !text(value.criteria) || value.criteria.length > 6000) {
    throw new MatcherError(400, "Provide search criteria of up to 6000 characters.");
  }
  if (value.evaluation_mode !== undefined && value.evaluation_mode !== 'conditions') throw new MatcherError(400, 'Unsupported evaluation mode.');
  if (value.record_missing_info !== undefined && typeof value.record_missing_info !== 'boolean') throw new MatcherError(400, 'Invalid Missing Info option.');
  if (value.match_threshold !== undefined && (value.evaluation_mode !== 'conditions' || typeof value.match_threshold !== 'number' || !Number.isFinite(value.match_threshold) || value.match_threshold < 0 || value.match_threshold > 100)) throw new MatcherError(400, 'Conditional match percentage must be between 0 and 100.');
  return { criteria: value.criteria.trim(), ...(value.match_threshold === undefined ? {} : { match_threshold: value.match_threshold }), ...(value.evaluation_mode ? { evaluation_mode: 'conditions' as const, record_missing_info: value.record_missing_info !== false } : {}) };
}
