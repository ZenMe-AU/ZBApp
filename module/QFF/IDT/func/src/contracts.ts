/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
export interface TwinSource {
  id: string;
  kind: "identity" | "preference" | "observation";
  text: string;
  research_kind?: "interest" | "goal" | "wish";
  source_identity_id?: string;
  source_type?: string;
  created_at?: string;
  status?: string;
  confidence?: number;
}
export interface TwinContext {
  source_coverage?: { identity: number; preference: number; observation: number };
  retrieval?: { tool: string; filters: unknown; page: { has_more: boolean; total: number; next_offset: number | null } }[];
  identity_id: string;
  display_name: string;
  identity_revision: string;
  input_revision: string;
  include_profile: boolean;
  sources: TwinSource[];
  private_topics: string[];
}
export interface TwinView {
  identity_id: string;
  display_name: string;
  identity_revision: string;
  input_revision: string;
  twin_version: string;
  computed_at: string;
  coverage: { identity: number; preference: number; observation: number };
  available: boolean;
  reason?: string;
}
export interface TwinMessage { role: "user" | "assistant"; content: string }
export interface TwinQuery { message: string; history: TwinMessage[]; include_profile: boolean; request_id?: string }
export interface TwinPersistence {
  status: "failed";
  message: string;
}
export interface TwinAnswer extends TwinView {
  status: "grounded" | "uncertain" | "general" | "private";
  reply: string;
  evidence: { source_id: string; quote: string; kind: TwinSource["kind"]; source_identity_id?: string; created_at?: string }[];
  unknowns: string[];
  // An answer remains safe to show even if optional learning could not be saved.
  persistence?: TwinPersistence;
}

// Public execution metadata only; never model reasoning, arguments or source contents.
export type TwinProgress =
  | { stage: "loading" | "generating" | "reviewing" }
  | { stage: "tool"; tool: string; status: "running" | "ok" | "denied" | "error" };
