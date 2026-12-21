/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import type { TwinAnswer } from "../../IDT/func/src/contracts.ts";

export type Turn = { question: string; requestId?: string; result?: TwinAnswer; error?: string };
export type Exploration = { chatId: string; createdAt: string; turns: Turn[]; draft: string; includeProfile: boolean };
export type ChatHistory = { chats: Exploration[]; selected: string };
export const historyKey = (id: string) => `qff-twin-chats-v1:${id}`;
export const newExploration = (includeProfile = false): Exploration => ({ chatId: crypto.randomUUID(), createdAt: new Date().toISOString(), turns: [], draft: "", includeProfile });
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const date = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");

// Stored browser data is untrusted and must belong to the selected fixture.
export function parseHistory(raw: string, id: string): ChatHistory {
  const data: unknown = JSON.parse(raw);
  if (!record(data) || data.version !== 1 || data.identity_id !== id || !record(data.history)) throw new Error("Invalid history");
  const history = data.history;
  if (!Array.isArray(history.chats) || !history.chats.length || typeof history.selected !== "string") throw new Error("Invalid chats");
  const ids = new Set<string>();
  for (const chat of history.chats) {
    if (!record(chat) || typeof chat.chatId !== "string" || !chat.chatId || ids.has(chat.chatId) || !date(chat.createdAt)
      || typeof chat.draft !== "string" || typeof chat.includeProfile !== "boolean" || !Array.isArray(chat.turns)) throw new Error("Invalid chat");
    ids.add(chat.chatId);
    for (const turn of chat.turns) {
      if (!record(turn) || typeof turn.question !== "string" || (turn.requestId !== undefined && (typeof turn.requestId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(turn.requestId))) || (turn.error !== undefined && typeof turn.error !== "string")) throw new Error("Invalid turn");
      const answer = turn.result;
      if (answer !== undefined) {
        if (!record(answer) || answer.identity_id !== id || typeof answer.display_name !== "string" || typeof answer.reply !== "string"
          || !["grounded", "uncertain", "general", "private"].includes(answer.status as string) || !date(answer.computed_at)
          || !strings(answer.unknowns) || !Array.isArray(answer.evidence)) throw new Error("Invalid answer");
        if (answer.persistence !== undefined && (!record(answer.persistence) || answer.persistence.status !== "failed" || typeof answer.persistence.message !== "string")) throw new Error("Invalid answer");
        for (const source of answer.evidence) {
          if (!record(source) || typeof source.source_id !== "string" || typeof source.quote !== "string"
            || !["identity", "preference", "observation"].includes(source.kind as string)
            || (source.kind === "observation" && (typeof source.source_identity_id !== "string" || !date(source.created_at)))) throw new Error("Invalid evidence");
        }
      } else if (!turn.error) {
        turn.error = "Exploration interrupted. Retry to get a response.";
      }
    }
  }
  if (!ids.has(history.selected)) throw new Error("Invalid selected chat");
  return history as ChatHistory;
}
