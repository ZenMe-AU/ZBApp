/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

export type PreferenceKind = "interest" | "want" | "value" | "boundary";
export interface Affinity { persona: string; affinity: number }
export interface PreferenceInput {
  keyword: string;
  definition: string;
  kind: PreferenceKind;
  personas: Affinity[];
  want_type?: "wish" | "goal";
}
export interface Preference extends PreferenceInput {
  preference_id: string;
  superseded_by?: string;
  supersedes?: string;
  buddy_approval?: { proposal_id: string; approved_at: string };
}
export interface PersonalDetail { label: string; value: string }
export interface Identity {
  identity_id: string;
  buddy_contact_creation?: { proposal_id: string; approved_at: string; identity: ContactCreation };
  buddy_identity_updates?: Record<string, { field: ContactField; value: string | number | null; approved_at: string }>;
  buddy_contact_updates?: Record<string, { field: ContactField; value: string | number | null; approved_at: string }>;
  name?: string;
  age?: number;
  gender?: string;
  location?: string;
  occupation?: string;
  summary?: string;
  details?: PersonalDetail[];
  personas?: { name: string; description: string }[];
}
export interface ProfileSnapshot {
  revision: string;
  identity_revision: string;
  profile_revision: string;
  profile: {
    identity: Identity;
    properties: { identity_id: string; preferences: Preference[] };
    relations: unknown;
  };
}

export interface ContactSnapshot {
  contact_id: string;
  owner_identity_id: string;
  identity_revision: string;
  revision: string;
  identity: Identity;
  preferences: Preference[];
}

export type BuddyCategory = "like" | "dislike" | "want" | "goal" | "value" | "boundary";
export interface BuddyMessage { role: "user" | "assistant"; content: string }
export interface PreferenceProposal {
  proposal_type?: "preference";
  contact_create?: never;
  contact_update?: never;
  proposal_id: string;
  target_contact_id?: string;
  target_name?: string;
  revision: string;
  category: BuddyCategory;
  preference: PreferenceInput;
  evidence: string;
  reason: string;
  source?: Preference;
  similar: Preference[];
}
export type ContactField = "name" | "age" | "gender" | "location" | "occupation" | "summary";
export interface ContactUpdateProposal {
  proposal_type: "contact_update";
  contact_create?: never;
  proposal_id: string;
  target_contact_id: string;
  target_name: string;
  revision: string;
  category: "contact";
  evidence: string;
  reason: string;
  contact_update: { field: ContactField; value: string | number | null; previous: string | number | null };
  preference?: never;
  source?: never;
  similar?: never;
}
export type ContactCreation = Pick<Identity, "name" | "age" | "gender" | "location" | "occupation" | "summary"> & { name: string };
export interface ContactCreateProposal {
  proposal_type: "contact_create";
  proposal_id: string;
  target_contact_id: string;
  target_name: string;
  revision: string;
  category: "contact";
  evidence: string;
  reason: string;
  contact_create: ContactCreation;
  contact_update?: never;
  preference?: never;
  source?: never;
  similar?: never;
}
export interface IdentityUpdateProposal {
  proposal_type: "identity_update";
  proposal_id: string;
  revision: string;
  category: "identity";
  evidence: string;
  reason: string;
  identity_update: { field: ContactField; value: string | number | null; previous: string | number | null };
  target_contact_id?: never;
  target_name?: never;
  contact_create?: never;
  contact_update?: never;
  preference?: never;
  source?: never;
  similar?: never;
}
export type BuddyProposal = IdentityUpdateProposal | PreferenceProposal | ContactUpdateProposal | ContactCreateProposal;
export type BuddyMode = "chat" | "diary";
export type DiaryFocus = "today" | "future";
export interface BuddyTokenUsage {
  ai_calls?: number; metered_calls?: number; priced_calls?: number;
  cost_min_usd?: number; cost_max_usd?: number;
  model: string;
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  cached_input_tokens?: number;
  reasoning_tokens?: number;
  context_window_tokens?: number;
}
export interface BuddyUsage {
  created_at: string;
  tokens?: BuddyTokenUsage;
  context: { characters: number; character_limit?: number; version?: number; truncated?: boolean; loaded_at?: string; messages: number; memories: number; preferences: number; decisions: number; contacts?: number; available_contacts?: number };
}
export const recommendationFeedbackLabels = {
  another_suggestion: "Another suggestion",
  not_now: "Not for now",
} as const;
export const isRecommendationFeedback = (kind: string) => Object.hasOwn(recommendationFeedbackLabels, kind);
export const buddyFeedbackLabels = {
  ...recommendationFeedbackLabels,
  too_generic: "Too generic",
  misunderstood: "You misunderstood",
  more_specific: "Be more specific",
} as const;
export type BuddyFeedbackKind = keyof typeof buddyFeedbackLabels;
export interface BuddyFeedback { kind: BuddyFeedbackKind; target_request_id: string }
export interface BuddyTurn {
  recommendation?: boolean;
  missing_info_question_ids?: string[];
  feedback?: BuddyFeedback;
  request_id: string;
  content: string;
  created_at: string;
  status: "processing" | "complete" | "failed";
  reply?: string;
  error?: string;
  /** A non-fatal learning or generated-update issue after a valid reply. */
  notice?: string;
  generation_id?: string;
  started_at?: string;
  usage?: BuddyUsage[];
}
export interface BuddyConversation {
  purpose?: "missing_info";
  missing_question_id?: string;
  conversation_id: string;
  title: string;
  mode: BuddyMode;
  diary_date?: string;
  diary_focus?: DiaryFocus;
  created_at: string;
  updated_at: string;
  turns: BuddyTurn[];
}
export type SavedBuddyProposal = BuddyProposal & {
  priority?: 1 | 2;
  conversation_id: string;
  request_id: string;
  created_at: string;
  resolved_at?: string;
  status: "pending" | "resolved" | "approved" | "archived" | "dismissed";
  original_identity_update?: IdentityUpdateProposal["identity_update"];
  original_preference?: PreferenceInput;
  original_category?: BuddyCategory;
  original_contact_update?: ContactUpdateProposal["contact_update"];
  original_contact_create?: ContactCreation;
  archived_at?: string;
  history?: { action: "archived" | "restored"; at: string }[];
  preference_id?: string;
  approved_at?: string;
}
export interface BuddyMemory {
  version: 1;
  identity_id: string;
  conversations: BuddyConversation[];
  proposals: SavedBuddyProposal[];
}
export interface BuddyMemorySnapshot { revision: string; memory: BuddyMemory }
export interface BuddyReply {
  conversation_id: string;
  request_id: string;
  reply?: string;
  error?: string;
  /** A non-fatal learning or generated-update issue after a valid reply. */
  notice?: string;
  proposals: SavedBuddyProposal[];
}
export interface BuddyAvailability { available: boolean; reason?: string }
