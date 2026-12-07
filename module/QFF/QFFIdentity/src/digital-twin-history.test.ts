/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { newExploration, parseHistory } from "./digital-twin-history.ts";

test("browser history preserves separate chats, drafts, source scopes and interrupted requests", () => {
  const first = newExploration(), second = newExploration(true);
  first.turns.push({ question: "An interrupted question" });
  second.draft = "Keep this draft";
  const saved = { version: 1, identity_id: "DT", history: { chats: [first, second], selected: second.chatId } };
  const restored = parseHistory(JSON.stringify(saved), "DT");
  assert.equal(restored.chats.length, 2);
  assert.equal(restored.selected, second.chatId);
  assert.equal(restored.chats[1].draft, "Keep this draft");
  assert.equal(restored.chats[1].includeProfile, true);
  assert.match(restored.chats[0].turns[0].error!, /interrupted/);
  assert.throws(() => parseHistory(JSON.stringify(saved), "OTHER"));
  assert.throws(() => parseHistory("broken", "DT"));
  assert.throws(() => parseHistory(JSON.stringify({ ...saved, history: { ...saved.history, selected: "missing" } }), "DT"));
});

test("stored answers cannot inject a different identity or malformed evidence", () => {
  const chat = newExploration();
  const answer = { identity_id: "DT", display_name: "Synthetic Taylor", reply: "A synthetic reply.", status: "general", computed_at: new Date().toISOString(), evidence: [], unknowns: [] };
  const saved = (result: unknown) => JSON.stringify({ version: 1, identity_id: "DT", history: { chats: [{ ...chat, turns: [{ question: "Hello", result }] }], selected: chat.chatId } });
  assert.equal(parseHistory(saved(answer), "DT").chats[0].turns[0].result?.reply, answer.reply);
  assert.throws(() => parseHistory(saved({ ...answer, identity_id: "OTHER" }), "DT"));
  assert.throws(() => parseHistory(saved({ ...answer, evidence: [null] }), "DT"));
});
