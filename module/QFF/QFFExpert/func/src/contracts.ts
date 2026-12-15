/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
export type FindingStatus = 'match' | 'no_match' | 'insufficient_info' | 'error';
export interface Evidence { source_id: string; quote: string; kind?: string; source_identity_id?: string; created_at?: string }
export interface ConditionEvaluation {
  score: number; threshold: number; coverage: number; required_status: 'matched' | 'not_matched' | 'unknown'; explanation: string;
  conditions: { definition_quote?: string; applicable: boolean; id: string; label: string; requirement: 'required' | 'optional'; reason: string; question: string; status: 'matched' | 'not_matched' | 'unknown'; explanation: string; evidence: Evidence[] }[];
}
export interface Finding {
  evaluation?: ConditionEvaluation;
  identity_id: string;
  display_name: string;
  origin: 'matcher' | 'idt';
  criteria: string;
  question?: string;
  status: FindingStatus;
  summary: string;
  evidence: Evidence[];
  unknowns: string[];
  revision?: string;
  input_revision?: string;
  observed_at: string;
}
export interface ResearchResult { request_id: string; complete: boolean; total_identities: number; findings: Finding[]; metrics?: Record<string, number>; warnings?: string[]; plan?: { ignored_attributes?: string[]; target: string; interpretation: string; required: unknown; conditions?: unknown[] } }
export interface SearchRequest { criteria: string; evaluation_mode?: 'conditions'; record_missing_info?: boolean; match_threshold?: number }
export interface QueryRequest extends SearchRequest { identity_ids: string[]; question: string }
export class ExpertError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const text = (v: unknown, max = 6000): v is string => typeof v === 'string' && !!v.trim() && v.length <= max;
export const fixtureId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9_-]{1,120}$/i.test(v);
export function parseSearch(value: unknown): SearchRequest {
  if (!record(value) || !text(value.criteria)) throw new ExpertError(400, 'Enter search criteria of up to 6000 characters.');
  if (value.match_threshold !== undefined && (typeof value.match_threshold !== 'number' || !Number.isFinite(value.match_threshold) || value.match_threshold < 0 || value.match_threshold > 100)) throw new ExpertError(400, 'Match percentage must be between 0 and 100.');
  return { criteria: value.criteria.trim(), ...(value.match_threshold === undefined ? {} : { match_threshold: value.match_threshold }) };
}
export function parseQuery(value: unknown): QueryRequest {
  const search = parseSearch(value);
  if (!record(value) || !text(value.question) || !Array.isArray(value.identity_ids) || !value.identity_ids.length
    || !value.identity_ids.every(fixtureId) || new Set(value.identity_ids).size !== value.identity_ids.length) {
    throw new ExpertError(400, 'Choose unique fixture identities and enter a question of up to 6000 characters.');
  }
  return { ...search, identity_ids: value.identity_ids, question: value.question.trim() };
}
