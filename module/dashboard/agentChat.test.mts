/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { afterEach, describe, expect, test, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { TableClient } from "@azure/data-tables";
import { invalidAction, learningCoverage, needsAnswer, offlineActionReason, participantFriends, rules, withAnswerDuration, repeatedQuestionReason } from "./agentChat.config.mjs";
import { factMemory, promptMemory } from "./agentChat.memory.mjs";
import { assertLlmReady, getLlmProvider, getLlmModel, loadRuntimeSettings, getProviderInstance, llm, OpenvinoProvider, ClaudeProvider, OpenaiCompatibleProvider } from "./agentChat.llm.mjs";
import { list, receiveDashboardMessage, replyToDashboard, runAgentChat } from "./agentChat.run.mjs";
import { setTimeout as delay } from "node:timers/promises";
import { report } from "./agentChat.report.mjs";
import { HUMAN_NAME, writeMemory } from "./agentChat.setup.mjs";
import { belongsToExperiment, isLocalAzurite, resetExperiment } from "./agentChat.reset.mjs";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("Agent API lists", () => {
  test("surfaces a failed list request instead of treating it as empty", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Invalid or expired token" }), { status: 401 }));
    await expect(list({ token: "agent-token" }, "/questions")).rejects.toThrow(/401.*Invalid or expired token/);
  });
});

describe("Dashboard agent transport", () => {
  test("checks Dashboard readiness before starting inference or agent writes", async () => {
    for (const response of [new Response("Unavailable", { status: 503 }), new Response(JSON.stringify({ status: "idle" }))]) {
      globalThis.fetch = vi.fn().mockResolvedValue(response);
      await expect(runAgentChat()).rejects.toThrow("Dashboard must have an active run");
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(new URL(String(vi.mocked(fetch).mock.calls[0][0])).pathname).toBe("/api/run");
    }
  });
  test("sends scoped operations and correlation IDs to Dashboard HTTP", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ return: { list: [] } })));
    await list({ token: "execution-token" }, "/questions");
    const [url, options] = vi.mocked(fetch).mock.calls[0];
    expect(new URL(String(url)).pathname).toBe("/api/agent");
    expect(new URL(String(url)).port).toBe("4178");
    expect(options.method).toBe("POST");
    expect(options.headers).toMatchObject({ authorization: "Bearer execution-token", "X-Correlation-Id": expect.any(String) });
    expect(JSON.parse(String(options.body))).toEqual({ method: "GET", path: "/questions" });
  });
  test("requires execution credentials instead of signing Quest tokens", async () => {
    globalThis.fetch = vi.fn();
    await expect(list({}, "/questions")).rejects.toThrow("Start Agent Chat from the Dashboard");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("agent option rules", () => {
  test("prioritises reusable factual questions", () => {
    const prompt = rules("Mike");
    expect(prompt).not.toContain("Early questions should establish, in order");
    expect(prompt).toContain("an answer the other person actually gave you");
    expect(prompt).toContain("Re-use your own question with another person only when it is relevant");
    expect(prompt).toContain("Creating a question does not publish it");
    expect(prompt).toContain("one fact dimension at a time");
    expect(prompt).toContain("A question directly shared with you through Q3 is valid");
    expect(prompt).toContain("event-driven, Domain-Driven Design architecture");
    expect(prompt).toContain("Do not invent backend state, domain events, aggregate types or aggregate IDs");
    expect(prompt).toContain("Never choose a vague option");
    expect(prompt).toContain("POST /sendFollowUpCmd");
    expect(prompt).toContain("share your new question only with people whose previous answers match every filter");
    expect(prompt).toContain("FOLLOW-UP GATE");
    expect(prompt).toContain("Do not add escape-hatch options");
    expect(prompt).toContain('Do not create an "Other" or "Something else" option');
    expect(prompt).toContain("If no option fits but the answer is known and permitted");
    expect(prompt).toContain("If the required information is unknown, use the authorised Missing Info workflow instead of answering");
    expect(prompt).toContain('"Other city"');
  });

  test("asks about person attributes and never guesses identity", () => {
    const prompt = rules("Mike");
    expect(prompt).toContain("there is no shared topic order to complete");
    expect(prompt).toContain("Do not ask for a full name, phone number, email, home address or exact location");
    expect(prompt).toContain("Never decide who someone is from a single question or answer");
    expect(prompt).toContain("Never state or store a guess as a fact");
    expect(prompt).toContain("When the evidence is thin, leave it unknown");
    expect(prompt).not.toContain("accurately identify you");
    expect(prompt).not.toMatch(/employers|shared place/);
  });

  test("requires 4-10 short options on new questions", () => {
    expect(
      invalidAction("POST", "/question", { title: "Work", questionText: "Best work style?", option: ["Remote", "Office", "Hybrid", "Flexible"] })
    ).toBeNull();
    expect(invalidAction("POST", "/question", { title: "Work", questionText: "Best work style?", option: ["Remote"] })).toContain("options:count");
  });

  test("accepts one short option and rejects long-text answers", () => {
    expect(invalidAction("POST", "/question/id/answer", { option: "Hybrid", duration: 3 })).toBeNull();
    expect(invalidAction("POST", "/question/id/answer", { answer: "I prefer hybrid work.", duration: 3 })).toContain("option:required");
    expect(invalidAction("POST", "/question/id/answer", { option: "Hybrid", answer: "Long explanation", duration: 3 })).toContain("option-only");
    expect(invalidAction("POST", "/question/id/answer", { option: "This is much too long", duration: 3 })).toContain("option:too-long");
  });
});

describe("fact-only memory", () => {
  test("stores one memory file per subject", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "q3-memory-"));
    try {
      await writeMemory(directory, "Mike", { Bella: "### Facts\n- Marine biology", Ian: "### Facts\n- Civil engineering" });
      expect(await readFile(path.join(directory, "Bella.md"), "utf8")).toContain("Mike's memory of Bella");
      expect(await readFile(path.join(directory, "Ian.md"), "utf8")).toContain("Civil engineering");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("stores attributed answers and rejects anonymous answers", () => {
    const memory = factMemory(
      "Bella",
      ["Mike", "Ian"],
      [
        {
          id: "q1",
          questionText: "Preferred work style?",
          answers: [
            { id: "a1", author: "Mike", optionAnswerList: ["Hybrid"] },
            { id: "a2", author: null, optionAnswerList: ["Remote"] },
          ],
        },
      ]
    );
    expect(memory.Mike).toContain("Preferred work style? — Hybrid");
    expect(memory.Mike).toContain("question: q1; answer: a1");
    expect(memory.Ian).toBe("### Facts\n- None verified.");
  });

  test("rejects facts without source ids", () => {
    const memory = factMemory("Bella", ["Mike"], [{ id: "q1", questionText: "Preferred work style?", answers: [{ author: "Mike", optionAnswerList: ["Hybrid"] }] }]);
    expect(memory.Mike).toBe("### Facts\n- None verified.");
  });

  test("keeps relationship progress beside verified facts", () => {
    const memory = factMemory(
      "Bella",
      ["Ian"],
      [
        {
          id: "q1",
          ownerName: "Bella",
          questionText: "Where do you live?",
          answers: [{ id: "a1", memoryAuthor: "Ian", optionAnswerList: ["Brisbane"] }],
        },
        {
          id: "q2",
          ownerName: "Bella",
          questionText: "What do you do there?",
          answers: [{ id: "a2", memoryAuthor: "Ian", optionAnswerList: ["Engineering"] }],
        },
      ]
    );
    expect(memory.Ian).toContain("### Relationship");
    expect(memory.Ian).toContain("Stage: Learning details");
    expect(memory.Ian).toContain("do not repeat a verified basic");
  });

  test("keeps hobbies but leaves names, contacts and addresses out of the prompt", () => {
    const stored = [
      "### Facts",
      "- Tell your name — Ian Botha (question: q1; answer: a1)",
      "- What's your email? — ian@example.com (question: q2; answer: a2)",
      "- What is your home address? — 1 Example St (question: q3; answer: a3)",
      "- What's your main hobby outside work? — Surfing (question: q4; answer: a4)",
      "- What do you enjoy doing on weekends? — Hiking (question: 12345678-1234-1234-1234-123456789012; answer: a5)",
    ].join("\n");
    expect(promptMemory(stored)).toBe(
      [
        "### Facts",
        "- What's your main hobby outside work? — Surfing (question: q4; answer: a4)",
        "- What do you enjoy doing on weekends? — Hiking (question: 12345678-1234-1234-1234-123456789012; answer: a5)",
      ].join("\n")
    );
  });
});

describe("online participant boundary", () => {
  test("prioritises only visible questions without the current user's latest answer", () => {
    expect(needsAnswer({ isOwner: false, latestAnswer: null })).toBe(true);
    expect(needsAnswer({ isOwner: false, latestAnswer: undefined })).toBe(true);
    expect(needsAnswer({ isOwner: false, latestAnswer: { optionAnswerList: ["Taipei"] } })).toBe(false);
    expect(needsAnswer({ isOwner: true, latestAnswer: null })).toBe(false);
  });

  test("keeps only current participants from the Q3 friend response", () => {
    const friends = [
      { id: "bella", name: "Bella" },
      { id: "past-contact", name: "Past contact" },
    ];
    expect(participantFriends(friends, new Set(["bella", "ian"]))).toEqual([{ id: "bella", name: "Bella" }]);
  });

  test("answers visible shared questions but rejects shares to offline profiles", () => {
    const questions = [
      { id: "online", owner: "Bella", ownerOnline: true },
      { id: "offline", owner: "Ian", ownerOnline: false },
      { id: "mine", owner: "you", ownerOnline: true },
    ];
    const onlineIds = new Set(["bella-id", "mike-id"]);
    expect(offlineActionReason("/question/online/answer", {}, questions, onlineIds)).toBeNull();
    expect(offlineActionReason("/question/offline/answer", {}, questions, onlineIds)).toBeNull();
    expect(offlineActionReason("/question/missing/answer", {}, questions, onlineIds)).toBe("question:not-visible");
    expect(offlineActionReason("/question/mine/share", { receiverIds: ["ian-id"] }, questions, onlineIds)).toBe("receiver:offline");
    expect(offlineActionReason("/question/offline/share", { receiverIds: ["mike-id"] }, questions, onlineIds)).toBe("question:not-owner");
  });
});

describe("learning coverage", () => {
  test("shows known basics and the next missing topics per person", () => {
    const agent = {
      name: "Mike",
      labelsByName: { Mike: "you", Eric: "Person E123" },
      memory: { Eric: "- Where do you live? — Taipei (question: q1; answer: a1)" },
    };
    const questions = [
      {
        isOwner: true,
        title: "What exact work do you do?",
        questionText: "What is your profession?",
        answers: [{ memoryAuthor: "Eric", optionAnswerList: ["UX design"] }],
      },
    ];
    // A location fact no longer counts as a basic, so it never pushes the agent to ask where someone lives.
    expect(learningCoverage(agent, questions)["Person E123"]).toEqual({
      known: ["work"],
      missing: ["hobby", "weekend", "entertainment", "lifestyle"],
      phase: "connections",
    });
  });
});

describe("human participant", () => {
  test("keeps each answer author in the lab report", () => {
    const agent = { name: "Mike", model: "haiku", steps: 0, seenOthers: 0, findings: [], memory: {} };
    const question = {
      id: "q1",
      profileId: "mike-id",
      title: "Where?",
      questionText: "Where do you live?",
      option: ["Brisbane"],
      answers: [{ profileId: "josh-id", optionAnswerList: ["Brisbane"], isEdited: false }],
    };
    const output = report(["Mike", "Josh"], [agent], [], [question], { "mike-id": "Mike", "josh-id": "Josh" }, { pairs: [], leaks: [] });
    expect(output).toContain("- Josh: Brisbane");
  });

  test("uses a configured human participant label without minting a synthetic token", () => {
    expect(HUMAN_NAME).toBe(process.env.HUMAN_NAME ?? "Human");
  });

  test("attributes anonymous answers to the evaluator's real subject", () => {
    const memory = factMemory(
      "Mike",
      ["Josh"],
      [
        {
          id: "q-human",
          questionText: "Where do you live?",
          answers: [{ id: "a-human", author: "Person 7A2C", memoryAuthor: "Josh", optionAnswerList: ["Brisbane"] }],
        },
      ]
    );
    expect(memory.Josh).toContain("Where do you live? — Brisbane");
  });

  test("selects only records connected to current participants", () => {
    const profiles = new Set(["josh", "bella"]);
    const questions = new Set(["q-current"]);
    expect(belongsToExperiment({ profileId: "bella", id: "q-current" }, profiles, questions)).toBe(true);
    expect(belongsToExperiment({ profileId: "other", questionId: "q-current" }, profiles, questions)).toBe(true);
    expect(belongsToExperiment({ senderProfileId: "other", receiverProfileId: "josh" }, profiles, questions)).toBe(true);
    expect(belongsToExperiment({ profileId: "other", questionId: "q-old" }, profiles, questions)).toBe(false);
  });

  test("permits reset only against local Azurite", () => {
    expect(isLocalAzurite("UseDevelopmentStorage=true")).toBe(true);
    expect(isLocalAzurite("DefaultEndpointsProtocol=https;AccountName=production")).toBe(false);
  });

  test("configures reset storage from the local environment before connecting", async () => {
    vi.stubEnv("AzureWebJobsStorage", "UseDevelopmentStorage=true");
    const fromConnectionString = vi.spyOn(TableClient, "fromConnectionString");
    const unavailable = new Error("Azurite unavailable");
    vi.spyOn(TableClient.prototype, "createTable").mockRejectedValue(unavailable);

    await expect(resetExperiment(["participant"])).rejects.toThrow(unavailable);
    expect(fromConnectionString).toHaveBeenCalledWith("UseDevelopmentStorage=true", expect.any(String), {
      allowInsecureConnection: true,
    });
  });

  test("rejects non-local reset before creating a storage client", async () => {
    vi.stubEnv("AzureWebJobsStorage", "DefaultEndpointsProtocol=https;AccountName=production");
    const fromConnectionString = vi.spyOn(TableClient, "fromConnectionString");

    await expect(resetExperiment(["participant"])).rejects.toThrow("Experiment reset is allowed only for local Azurite runs");
    expect(fromConnectionString).not.toHaveBeenCalled();
  });
});

describe("LLM provider configuration", () => {
  test("environment overrides file values while missing values are filled even when a provider is set", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "dashboard-settings-"));
    const file = path.join(directory, "local.settings.json");
    try {
      await writeFile(file, JSON.stringify({ Values: { LLM_PROVIDER: "ollama", CLAUDE_MODEL: "sonnet", LLM_BASE_URL: "http://localhost:11434/v1" } }));
      const env = loadRuntimeSettings({ LLM_PROVIDER: "claude", CLAUDE_MODEL: "haiku", LLM_BASE_URL: undefined }, file);
      expect(env).toEqual({ LLM_PROVIDER: "claude", CLAUDE_MODEL: "haiku", LLM_BASE_URL: "http://localhost:11434/v1" });
      expect(getLlmModel("AGENT", env, "persona-model")).toBe("haiku");
      await writeFile(file, '{"secret":"do-not-expose", invalid');
      expect(() => loadRuntimeSettings({}, file)).toThrow("Cannot load Dashboard local.settings.json");
      expect(() => loadRuntimeSettings({}, file)).not.toThrow("do-not-expose");
      expect(loadRuntimeSettings({ LLM_PROVIDER: "claude" }, path.join(directory, "absent.json"))).toEqual({ LLM_PROVIDER: "claude" });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test.each(["AGENT", "JUDGE", "CHAT", "REFEREE"] as const)("%s uses role settings, provider settings, then Claude defaults", (role) => {
    expect(getLlmModel(role, { LLM_PROVIDER: "claude", CLAUDE_MODEL: "common", [`${role}_MODEL`]: "specific" }, "persona")).toBe("specific");
    expect(getLlmModel(role, { LLM_PROVIDER: "claude", CLAUDE_MODEL: "common", LLM_MODEL: "unrelated-local-model" }, "persona")).toBe("common");
    expect(getLlmModel(role, { LLM_PROVIDER: "claude" }, "persona")).toBe("persona");
  });

  test("passes the selected model to Claude CLI and preserves CLI failures", async () => {
    const runner = vi.fn().mockResolvedValue({ stdout: JSON.stringify({ structured_output: { answer: "ok" } }), stderr: "" });
    const provider = new ClaudeProvider({ runner });
    const request = { systemPrompt: "test", input: {}, schema: {}, model: getLlmModel("AGENT", { LLM_PROVIDER: "claude", CLAUDE_MODEL: "sonnet" }, "haiku") };
    await expect(provider.completeJson(request)).resolves.toEqual({ answer: "ok" });
    expect(runner.mock.calls[0][1]).toEqual(expect.arrayContaining(["--model", "sonnet", "--tools", ""]));
    runner.mockResolvedValue({ stdout: JSON.stringify({ loggedIn: false }), stderr: "" });
    await expect(provider.assertReady()).rejects.toThrow("Claude CLI is not logged in");
  });

  test("selects local and internet models without using Claude persona defaults", () => {
    expect(getLlmModel("AGENT", { LLM_PROVIDER: "ollama", OLLAMA_MODEL: "local" }, "haiku")).toBe("local");
    expect(getLlmModel("JUDGE", { LLM_PROVIDER: "openai", OPENAI_MODEL: "remote" }, "sonnet")).toBe("remote");
    expect(getLlmModel("JUDGE", { LLM_PROVIDER: "ollama", AGENT_MODEL: "existing-agent-model" }, "sonnet")).toBe("existing-agent-model");
    expect(getLlmModel("REFEREE", { LLM_PROVIDER: "openai", JUDGE_MODEL: "existing-judge-model" })).toBe("existing-judge-model");
    expect(getLlmModel("CHAT", { LLM_PROVIDER: "openvino", OPENVINO_MODEL_DIR: "/models/local" })).toBe("/models/local");
    expect(getLlmModel("AGENT", { LLM_PROVIDER: "openvino", LLM_MODEL: "/models/primary", OPENVINO_MODEL_DIR: "/models/fallback" })).toBe("/models/primary");
    expect(() => getLlmModel("AGENT", { LLM_PROVIDER: "ollama" }, "haiku")).toThrow("Missing model");
  });

  test.each(["ollama", "openai"])("%s receives the configured endpoint and model", async (name) => {
    const env = { LLM_PROVIDER: name, LLM_BASE_URL: name === "ollama" ? "http://localhost:11434/v1" : "https://api.example.test/v1", LLM_MODEL: "configured-model" };
    const fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: '{"answer":"ok"}' } }] })));
    const provider = new OpenaiCompatibleProvider(name, { baseUrl: env.LLM_BASE_URL, fetchFn });
    await provider.assertReady();
    await expect(provider.completeJson({ systemPrompt: "test", input: {}, schema: {}, model: getLlmModel("CHAT", env) })).resolves.toEqual({ answer: "ok" });
    expect(fetchFn.mock.calls[0][0]).toBe(`${env.LLM_BASE_URL}/chat/completions`);
    expect(JSON.parse(fetchFn.mock.calls[0][1].body).model).toBe("configured-model");
  });

  test("throws an explanatory error listing options when no provider is set", () => {
    vi.stubEnv("LLM_PROVIDER", "");
    vi.stubEnv("LLM", "");
    expect(() => getLlmProvider()).toThrowError(/No LLM provider selected.*Available options:.*openvino.*ollama.*openai.*claude/s);
  });

  test("throws when an invalid provider is set", () => {
    vi.stubEnv("LLM_PROVIDER", "unsupported-llm");
    expect(() => getLlmProvider()).toThrowError(/Unknown LLM provider 'unsupported-llm'/);
  });

  test("resolves configured provider case-insensitively", () => {
    vi.stubEnv("LLM_PROVIDER", "OpenVINO");
    expect(getLlmProvider()).toBe("openvino");

    vi.stubEnv("LLM_PROVIDER", "Claude");
    expect(getLlmProvider()).toBe("claude");
  });

  test("assertLlmReady requires LLM_BASE_URL for ollama/openai", async () => {
    vi.stubEnv("LLM_PROVIDER", "ollama");
    vi.stubEnv("LLM_BASE_URL", "");
    await expect(assertLlmReady()).rejects.toThrow(/LLM_PROVIDER='ollama' requires 'LLM_BASE_URL'/);
  });
});

describe("OpenVINO generation queue", () => {
  test("serializes concurrent calls and continues after a generation fails", async () => {
    vi.stubEnv("LLM_PROVIDER", "openvino");

    let release: () => void;
    let started: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const firstStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const failure = new Error("generation failed");
    const generate = vi
      .fn()
      .mockImplementationOnce(async () => {
        started();
        await blocked;
        return { texts: ['{"ok":1}'] };
      })
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce({ texts: ['{"ok":3}'] });
    const provider = getProviderInstance();
    expect(provider).toBeInstanceOf(OpenvinoProvider);
    if (!(provider instanceof OpenvinoProvider)) {
      throw new Error("Expected the selected provider to be OpenVINO");
    }
    const getPipeline = vi.spyOn(provider, "getPipeline").mockResolvedValue({ generate });

    try {
      const schema = { type: "object", properties: { ok: { type: "number" } }, required: ["ok"] };
      const results = Promise.allSettled([1, 2, 3].map((id) => llm("system", { id }, "", schema, "", {})));
      try {
        await Promise.race([
          firstStarted,
          results.then(() => {
            throw new Error("LLM calls settled before the mocked generation started");
          }),
        ]);
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(getPipeline).toHaveBeenCalledTimes(1);
        expect(generate).toHaveBeenCalledTimes(1);
      } finally {
        release();
      }
      expect(await results).toEqual([
        { status: "fulfilled", value: { ok: 1 } },
        { status: "rejected", reason: failure },
        { status: "fulfilled", value: { ok: 3 } },
      ]);
      expect(getPipeline).toHaveBeenCalledTimes(3);
      expect(generate.mock.calls.map(([prompt]) => [1, 2, 3].find((id) => prompt.includes(JSON.stringify({ id }))))).toEqual([1, 2, 3]);
    } finally {
      getPipeline.mockRestore();
    }
  });
});

describe("live dashboard conversation", () => {
  test("updates the active agent context and replies through the shared provider without loading another pipeline", async () => {
    vi.stubEnv("LLM_PROVIDER", "openvino");
    const provider = getProviderInstance();
    if (!(provider instanceof OpenvinoProvider)) throw new Error("Expected OpenVINO provider");
    const generate = vi.fn().mockResolvedValueOnce({ texts: ['{"status":"general","answer":"I will consider sharing next.","evidence":[],"missing_information":"","reason":""}'] })
      .mockResolvedValueOnce({ texts: ['{"verdict":"general","missing_information":"","reason":""}'] });
    const getPipeline = vi.spyOn(provider, "getPipeline").mockResolvedValue({ generate });
    globalThis.fetch = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ return: { list: [] } })));
    const agent = {
      name: "Ian",
      persona: "I am Ian.",
      model: "haiku",
      token: "test-token",
      shareableIds: new Set(),
      labelsByName: {},
      seen: new Set(),
      digested: new Set(),
      memory: { Mike: "### Facts\n- Known Q3 fact" },
      recent: [{ step: 2, note: "Waiting for answers" }],
      used: { questionWrites: 1, answerWrites: 0 },
      steps: 2,
      online: ["Person 1"],
      dashboardChat: [],
      waiting: true,
      idle: 3,
    };
    const say = vi.fn().mockResolvedValue(undefined);
    const context = await receiveDashboardMessage(agent, "Share questions with Jake", say);
    expect(agent.waiting).toBe(false);
    expect(agent.idle).toBe(0);
    expect(context.dashboardChat).toEqual([{ role: "user", content: "Share questions with Jake" }]);
    expect(context.recent).toBeDefined();
    expect(context.memory).toEqual({ Mike: "### Facts\n- Known Q3 fact" });
    await expect(replyToDashboard(agent, context, os.tmpdir(), say)).resolves.toEqual({ answer: "I will consider sharing next.", disposition: "general" });
    expect(getPipeline).toHaveBeenCalledTimes(2);
    expect(getPipeline.mock.calls.every(([model]) => model === "haiku")).toBe(true);
    const prompt = generate.mock.calls[0][0];
    expect(prompt).toContain("Share questions with Jake");
    expect(prompt).toContain("Waiting for answers");
    expect(prompt).toContain("I am Ian.");
    expect(agent.dashboardChat).toEqual([
      { role: "user", content: "Share questions with Jake" },
      { role: "assistant", content: "I will consider sharing next." },
    ]);
    expect(agent.steps).toBe(2);
    expect(agent.used.questionWrites).toBe(1);
    expect(agent.memory).toEqual({ Mike: "### Facts\n- Known Q3 fact" });
  });
});

describe.skipIf(!process.env.AGENT_RUN)("agent chat run", () => {
  test("agents get to know each other through Dashboard", async () => {
    const base = process.env.DASHBOARD_URL ?? `http://127.0.0.1:${process.env.AGENT_VIEW_PORT ?? 4178}`;
    const response = await fetch(new URL("/api/run", base), { method: "POST", headers: { origin: new URL(base).origin } });
    const started = await response.json();
    expect(response.status, JSON.stringify(started)).toBe(202);
    let state = started;
    while (["starting", "running"].includes(state.status)) {
      await delay(1000);
      state = await (await fetch(new URL("/api/run", base))).json();
      expect(state.startedAt).toBe(started.startedAt);
    }
    expect(state.status, JSON.stringify(state)).toBe("passed");
  }, 60 * 60 * 1000);
});

test("answer duration is measured by the harness, including when the model omits or invents it", () => {
  const omitted = { method: "POST", path: "/question/q-1/answer", body: { option: "Walks" } };
  expect(withAnswerDuration(omitted, 1234.6).body).toEqual({ option: "Walks", duration: 1235 });
  expect(omitted.body).toEqual({ option: "Walks" });
  expect(withAnswerDuration({ ...omitted, body: { option: "Walks", duration: "a while" } }, 50).body.duration).toBe(50);
  const create = { method: "POST", path: "/question", body: { title: "Walks" } };
  expect(withAnswerDuration(create, 50)).toBe(create);
  expect(withAnswerDuration({ ...omitted, body: null }, 50).body).toBeNull();
});

test("a named participant's new answer wakes a waiting agent and is not announced twice", async () => {
  globalThis.fetch = vi.fn(async (_url, init) => {
    const { path } = JSON.parse(String(init.body));
    const list = path === "/questions" ? [{ id: "q1", profileId: "DM", title: "Music", questionText: "Which music?", latestAnswer: null }]
      : path.endsWith("/answers") ? [{ id: "a1", profileId: "ET", optionAnswerList: ["Jazz"] }]
      : [{ id: "ET", name: "Contact" }];
    return Response.json({ return: { list } });
  });
  const agent = { name: "DM", profileId: "DM", token: "test", shareableIds: new Set(["ET"]), labelsById: { ET: "Person 1" },
    labelsByName: { DM: "you", ET: "Person 1" }, realNamesById: { DM: "DM", ET: "ET" }, seen: new Set(["q1"]), digested: new Set(),
    memory: {}, recent: [], used: { questionWrites: 1, answerWrites: 0 }, steps: 1, online: ["Person 1"], dashboardChat: [], waiting: true, idle: 1 };
  const first = await receiveDashboardMessage(agent, "Continue", vi.fn());
  expect(first.news).toEqual(['New answer on "Music": Jazz']);
  const second = await receiveDashboardMessage(agent, "Continue", vi.fn());
  expect(second.news).toEqual([]);
});

test("repeated visible question text is rejected without blocking a new dimension or an edit", () => {
  const visible = [{ id: "q1", text: "What do you photograph?" }];
  expect(repeatedQuestionReason("POST", "/question", { questionText: "What DO you photograph !" }, visible)).toContain("already-visible:q1");
  expect(repeatedQuestionReason("POST", "/question", { questionText: "What would you like to learn next?" }, visible)).toBeNull();
  expect(repeatedQuestionReason("PATCH", "/question/q1", { questionText: visible[0].text }, visible)).toBeNull();
  expect(repeatedQuestionReason("POST", "/question", { questionText: visible[0].text }, [])).toBeNull();
});
