/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { qffPersona } from "./qff-agent-context.mjs";
import type { QffIdentity } from "./qff-identities.mjs";
import { identityFacts } from "./agentChat.knowledge.mjs";
import { QUESTION_ANGLES } from "./agentChat.config.mjs";
import { getLlmModel } from "./agentChat.llm.mjs";

const setupDir = path.dirname(fileURLToPath(import.meta.url));
export const AGENTS_DIR = path.basename(setupDir) === "dist" ? path.resolve(setupDir, "..") : setupDir;
export const RUNTIME_DIR = process.env.DASHBOARD_RUNTIME_DIR ?? AGENTS_DIR;
export const RUNS_DIR = path.join(RUNTIME_DIR, "runs");
export const LOCK_PATH = path.join(RUNS_DIR, ".lock");
export const HUMAN_NAME = process.env.HUMAN_NAME ?? "Human";
const memoryTitle = (owner, subject) => `# ${owner}'s memory of ${subject}`;

const readMemoryFile = async (file, subject) => {
  const text = await readFile(file, "utf8").catch(error => { if (error.code === "ENOENT") return ""; throw error; });
  const separator = text.indexOf("\n\n");
  const body = text.startsWith("# ") && separator >= 0 ? text.slice(separator + 2).trim() : text.trim();
  return body.startsWith(`## ${subject}`) ? body.slice(subject.length + 3).trim() : body;
};

export async function writeMemory(directory, owner, memory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await Promise.all(
    Object.keys(memory).map((subject) => writeFile(path.join(directory, `${encodeURIComponent(subject)}.md`), `${memoryTitle(owner, subject)}\n\n${memory[subject] ?? ""}\n`, { mode: 0o600 }))
  );
}
const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

export async function takeLock() {
  await mkdir(RUNS_DIR, { recursive: true });
  try {
    await writeFile(LOCK_PATH, String(process.pid), { flag: "wx" });
  } catch {
    const pid = Number(await readFile(LOCK_PATH, "utf8").catch(() => 0));
    if (pid && isAlive(pid)) throw new Error(`Another agent run (pid ${pid}) is active; see ${LOCK_PATH}`);
    await writeFile(LOCK_PATH, String(process.pid));
  }
}

export async function loadAgent(identity: QffIdentity, subjects: string[]) {
  const name = identity.identityId;
  const persona = qffPersona(identity);
  const memoryDirectory = path.join(RUNTIME_DIR, "participants", name, "memory");
  const memory = Object.fromEntries(await Promise.all(subjects.filter(subject => subject !== name).map(async subject =>
    [subject, await readMemoryFile(path.join(memoryDirectory, `${encodeURIComponent(subject)}.md`), subject)])));
  return {
    name,
    persona,
    confirmedFacts: identityFacts(identity),
    deferredQuestions: new Map<string, string>(),
    displayName: identity.displayName,
    questionAngle: QUESTION_ANGLES[Math.max(0, subjects.indexOf(name)) % QUESTION_ANGLES.length],
    model: getLlmModel("AGENT", process.env, "haiku"),
    token: JSON.parse(process.env.AGENT_EXECUTION_TOKENS ?? "{}")[name],
    memoryDirectory,
    memory,
    updated: new Set(),
    used: { questionWrites: 0, answerWrites: 0 },
    seen: new Set(),
    digested: new Set(),
    recent: [],
    dashboardChat: [] as { role: "user" | "assistant"; content: string }[],
    findings: [],
    steps: 0,
    errors: 0,
    waiting: false,
    idle: 0,
    done: false,
    profileId: "",
    realNamesById: {},
    labelsById: {},
    labelsByName: {},
    shareableIds: new Set(),
    online: [],
    seenOthers: 0,
  };
}
