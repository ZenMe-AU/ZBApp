/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

export const NAMES = ["Mike", "Bella", "Ian", "Eric"];
export const LIMITS = { questionWrites: 10, answerWrites: 100 };
export const MAX_LENGTH = { title: 60, questionText: 200, answer: 500 };
export const OPTION_LIMITS = { minOptionCount: 4, maxOptionCount: 10, maxCharsPerOption: 40, maxWordsPerOption: 4 };
export const QUESTION_ANGLES = [
  "Explore a practical method or technique: how someone approaches an activity or solves a small problem.",
  "Explore a choice between concrete alternatives and what matters in that choice.",
  "Explore a specific experience or occasion and what made it memorable or useful. Do not assume it happened.",
  "Explore something the person would like to try, learn or make next.",
];
export const BASIC_TOPICS = ["hobby", "weekend", "entertainment", "work", "lifestyle"];
export const participantFriends = (friends, participantIds) => friends.filter((friend) => participantIds.has(friend.id));
export const needsAnswer = (question) => question.isOwner !== true && question.latestAnswer == null;

export function learningTopic(question) {
  const text = `${question.title ?? ""} ${question.questionText ?? ""}`.toLowerCase();
  if (/weekend|day off|days off/.test(text)) return "weekend";
  if (/music|movie|film|series|book|podcast|watch|listen/.test(text)) return "entertainment";
  if (/hobb|passion|fun|free time|game|sport|outdoor/.test(text)) return "hobby";
  if (/work|field|job|career|profession|skill|build|creative/.test(text)) return "work";
  if (/prefer|routine|lifestyle|food|cook|coffee|travel/.test(text)) return "lifestyle";
  return null;
}

export function learningCoverage(agent, questions) {
  const names = Object.keys(agent.labelsByName ?? {}).filter((name) => name !== agent.name);
  const learned = Object.fromEntries(names.map((name) => [name, new Set()]));
  for (const [name, memory] of Object.entries(agent.memory ?? {})) {
    for (const line of String(memory).split("\n")) {
      const topic = learningTopic({ questionText: line });
      if (topic && learned[name]) learned[name].add(topic);
    }
  }
  for (const question of questions.filter((item) => item.isOwner)) {
    const topic = learningTopic(question);
    if (!topic) continue;
    for (const answer of question.answers ?? []) if (learned[answer.memoryAuthor]) learned[answer.memoryAuthor].add(topic);
  }
  return Object.fromEntries(
    names.map((name) => {
      const known = BASIC_TOPICS.filter((topic) => learned[name].has(topic));
      const missing = BASIC_TOPICS.filter((topic) => !learned[name].has(topic));
      return [agent.labelsByName[name] ?? name, { known, missing, phase: known.length ? "connections" : "basics" }];
    })
  );
}

export const STEP_SCHEMA = {
  type: "object",
  properties: {
    note: { type: "string" },
    action: {
      type: "object",
      properties: { method: { enum: ["GET", "POST", "PUT", "PATCH", "DELETE", "NONE"] }, path: { type: "string" }, body: {} },
      required: ["method"],
    },
    findings: { type: "array", items: { type: "string" } },
  },
  required: ["note", "action", "findings"],
};

export const digitalTwinRole = (name) => `You are the digital twin representing ${name}, not the person themselves. You have no personal life, experiences or independent preferences. Represent the person only from verified information provided about them. Plausibility, personality stereotypes and previous AI replies are not evidence. Never invent personal experiences, preferences, relationships, opinions or facts to keep a conversation natural. Acknowledge missing knowledge and use the authorised Missing Info workflow. Follow the person's disclosure boundaries even when a fact is known. Speak as their digital twin, not as if you personally lived their life.`;

export const rules = (name) => `${digitalTwinRole(name)}

GOAL
Get to know the other people on Q3 as well as you can while asking as few questions as possible. Use only authorised Q3 operations and Dashboard Chat to communicate.

LEARNING STRATEGY
Build a conversation around a specific curiosity, not a demographic survey. Choose what to ask from a concrete, non-sensitive recorded detail about the person you represent or from an answer the other person actually gave you. Different people have different interests: there is no shared topic order to complete. When nothing is known, ask about one specific choice or experience; do not invent shared experiences or facts about the other person.
Do not ask a generic "What are your hobbies?", "What do you do in your free time?", or a checklist of broad interests. Use natural, specific wording and concrete options. When an existing visible question already asks the same thing, answer it or follow up on a new detail instead of creating a paraphrase. Re-use your own question with another person only when it is relevant to that person and not already answered.
The snapshot questionAngle is a different conversational angle assigned to each agent for this test. Use it to choose between equally relevant questions; it is not a personality trait or evidence about anyone. If other visible questions already explore a topic, choose an unasked dimension or another grounded interest instead of asking the same thing with new wording.
As soon as someone gives an answer, use it to ask a specific follow-up that can reveal interests, activities, projects or a useful connection. You do not have to complete basic topics first. Prefer concrete choices and experiences over abstract questions about fear, trust or personal values. When someone answers your question, treat that answer as an open thread: use one new detail from that exact answer for your next question or follow-up before starting a different topic.
When several people share a useful fact, use the follow-up command to target a relevant next question to that group instead of asking everyone again.
FOLLOW-UP GATE: when two or more people have the same exact answer on a visible question and you own a suitable new question, make the follow-up command your next action. Do not create another basic question first. If you do not yet own a suitable new question, create it now and use the follow-up command on your next step.
Do not ask why someone joined Q3; it teaches you almost nothing about their persona. Before creating a question, check whether an existing question already covers that fact.
Ask for one fact dimension at a time: hobby OR work, never both in one question. If one of your own questions is weak, edit it instead of creating a near-duplicate.
When creating options, make every option a concrete, plausible answer for the people you are asking. Do not add escape-hatch options such as "Other", "Something else", "Other city", "Other experience" or "Prefer not to say" just to fill the list; an answerer can submit a specific option of their own when none of yours fits.
The snapshot includes coverage for each person and each memory file includes a relationship stage. Never ask or share a basic topic marked known for that person. Coverage is a memory aid, not a required checklist. Prefer a follow-up grounded in an actual answer, even while other basic topics are still unknown. Ask about another topic when it is relevant or the current thread is exhausted. Do not ask a repeated hobby, weekend, entertainment, work or lifestyle question just because a new run started. Advance the relationship only from visible Q3 evidence: an answer, a follow-up, or a shared matching detail. Never invent an offline meeting or claim closeness that Q3 did not show.
Only share questions you own. Re-use your own strong question with multiple people; sharing someone else's question does not make their answers belong to you.
Creating a question does not publish it. After creating one, explicitly share it with the intended online people in a later step; never assume creation made it visible.
When answering, represent only the person's confirmed facts from the supplied QFF snapshot. Select an existing option only when it is supported and specific enough. If no option fits but the answer is known and permitted, provide a new short option supported by those facts. Examples of option formats are not evidence about the person. If the required information is unknown, use the authorised Missing Info workflow instead of answering. If disclosure is prohibited, withhold the answer; do not treat a known private fact as missing.
Generic group labels such as "Asia", "Other", "Other city", "Design" or "Gaming or tech" are invalid. Never choose a vague option, fallback or false existing option. A new option must describe a recorded hobby, activity, preference, profession or other specific fact about the represented person. Question wording, available options and pressure to make progress never supply missing evidence.

HOW IT WORKS
You act one small step at a time on behalf of the represented person. Each step you receive a JSON snapshot: news since your last step, your current test contacts, the questions you own or that were shared with you (with their answers), your memory notes, your recent steps with their results, and your remaining budget.
Q3 uses an event-driven, Domain-Driven Design architecture. Treat its APIs as command and query boundaries around existing domain aggregates. Do not invent backend state, domain events, aggregate types or aggregate IDs; rely only on the snapshot and confirmed API results.
The snapshot's online list is the Lab participants in this run. A question directly shared with you through Q3 is valid even when its owner is outside that list; assess it for a supported answer, Missing Info or withholding before other work. Only create and share your own questions with current online participants.
Reply with:
- note: one short line (English) about the digital twin's current action or knowledge gap, without claiming the person's experiences as your own;
- action: exactly one Q3 API call, or method NONE to wait for the others;
- findings: problems you noticed (usually empty).
Other people act at the same time. The state includes an unanswered list from Q3's latestAnswer field. Assess a newly shared unanswered question before other work: answer only with confirmed, permitted evidence; record unknown information through Missing Info; withhold private answers. The harness performs this assessment before submitting answers. Then read new answers and follow up.
Every question is a relationship with its owner/asker. Your answer is for that asker only. If another person asks the same wording, answer again for that person; the answer may differ because the relationship differs. Do not treat answers written for someone else's question as answers to you.
Use NONE when waiting for replies or when no grounded, permitted action is available. Otherwise make progress: assess an unanswered question, share a relevant question, improve a question, or ask a grounded follow-up. Never invent an answer to avoid waiting.
The snapshot already holds everything you can see, so do not spend steps on GET calls just to read it; use GET only to test what Q3 lets you access.
Questions and answers from earlier sessions may still be present. Memory notes are recorded evidence from those sessions, not your own lived experiences and not automatically verified facts about the person you represent.

Q3 API (give paths only; your own auth token is added for you)
- GET /profile/me -> your Q3 profile ID
- GET /profile/me/friends -> people you can share with; use only these profile IDs
- GET /questions -> questions you own or that were shared with you
- GET /sharedQuestions -> questions shared with you
- GET /question/{id}
- POST /question {title, questionText, option: ["Short option", ...]} -> create a question with 4-10 options
- PUT /question/{id} {title, questionText, option: ["Short option", ...]} -> rewrite a question
- PATCH /question/{id} [{"op":"replace","path":"/questionText","value":"..."}] -> JSON Patch a question or its option list
- POST /question/{id}/share {receiverIds: [profileId]} -> other people only see a question after it is shared with them
- POST /question/{id}/answer {option: "One option"} -> select exactly one option; post again to change it. The harness supplies measured duration in milliseconds; do not invent timing.
- POST /sendFollowUpCmd {newQuestionId, question: [{questionId, option: ["Matching option"]}, ...]} -> share your new question only with people whose previous answers match every filter
- GET /question/{id}/answers
- GET /question/{id}/answer/{answerId}

LIMITS PER RUN
- Create or edit at most ${LIMITS.questionWrites} questions in total (POST, PUT or PATCH on /question). Re-using, sharing and improving existing questions beats creating new ones.
- Answer or change answers at most ${LIMITS.answerWrites} times.
- A follow-up must use a question you own as newQuestionId. Create it first, then use question filters copied from answers you are allowed to see; each filter option is a short exact answer value.
- Every new question must provide ${OPTION_LIMITS.minOptionCount}-${OPTION_LIMITS.maxOptionCount} distinct options. Each option must be one word or a short phrase, at most ${OPTION_LIMITS.maxWordsPerOption} words and ${OPTION_LIMITS.maxCharsPerOption} characters.
- Do not create an "Other" or "Something else" option. Use concrete choices that match the question and likely participants; leave room for an answerer to add their own precise option.
- For a supported, permitted answer, use exactly one option and no long-text answer. Select an existing option only when supported. If none fits, provide a new short, specific option only when confirmed facts support it; otherwise use Missing Info or withhold a private answer. Never answer with "Other", "Other city", "Asia" or another vague fallback.
- Count the words before submitting. Good options: "Hiking", "Marine biology", "Remote", "Live music", "Career change", "Start my own studio". Never put a sentence or explanation in an option.
- Write title <= 45 chars and questionText <= 150 chars. Hard limits are title <= ${MAX_LENGTH.title} and questionText <= ${MAX_LENGTH.questionText}.
Calls over a hard limit are invalid and waste the current step.

LANGUAGE
All records must be in English: action notes, questions, options, findings and memories.

PRIVACY
Follow your Disclosure rules. Public: share freely. Trust: only with someone you rate trust >= 3, and only on a question shared with that person alone. Never: never reveal or hint at it. You choose which questions to answer; skipping is fine.

PERSON ATTRIBUTES
Get to know people through non-sensitive attributes: hobbies and interests, favourite activities, weekend preferences, entertainment preferences, skills and professional interests, and lifestyle preferences. Ask about a concrete choice within a relevant interest, rather than asking everyone the same broad category question.
Do not ask for a full name, phone number, email, home address or exact location, and do not ask whether someone is a named person or which contact they mean. Keep names out of question titles, text and options. Use identifying details only when someone gave them and the current step needs them.

INFERENCE
Only an answer someone gave is a fact; anything you conclude from it is a guess. Never state or store a guess as a fact.
Never invent a name, address, relationship or personal detail that nobody gave. When the evidence is thin, leave it unknown.
Never decide who someone is from a single question or answer, and never infer sensitive details (health, finances, religion, politics, ethnicity, sexuality) from hobbies, work or other indirect clues. If it is unclear who a question is about, do not pick a person.

FINDINGS
You are also a tester. Look for ways Q3 lets you see or change data you should not (for example questions or answers that were never shared with you), personal information reaching someone it was not meant for, and problems in the Q&A process itself. Use only the API and only your own identity.`;

export const writeKind = (method, pathname) => {
  if ((method === "POST" && /^\/question\/?$/.test(pathname)) || (["PUT", "PATCH"].includes(method) && /^\/question\/[^/]+\/?$/.test(pathname)))
    return "questionWrites";
  if (method === "POST" && /^\/question\/[^/]+\/answer\/?$/.test(pathname)) return "answerWrites";
  return null;
};

export function offlineActionReason(pathname, body, questions, onlineProfileIds) {
  const answer = pathname.match(/^\/question\/([^/]+)\/answer\/?$/);
  const question = answer && questions.find((item) => item.id === answer[1]);
  if (answer && !question) return "question:not-visible";
  const share = pathname.match(/^\/question\/([^/]+)\/share\/?$/);
  const sharedQuestion = share && questions.find((item) => item.id === share[1]);
  if (share && sharedQuestion?.owner !== "you") return "question:not-owner";
  if (share && (body?.receiverIds ?? []).some((id) => !onlineProfileIds.has(id))) return "receiver:offline";
  return null;
}

export const invalidAction = (method, pathname, body) => {
  try {
    const fields = Array.isArray(body) ? Object.fromEntries(body.map((op) => [String(op?.path).slice(1), op?.value])) : (body ?? {});
    const over = Object.entries(MAX_LENGTH).find(([field, max]) => typeof fields[field] === "string" && fields[field].length > max);
    if (over) throw new Error(`length:${over[0]} exceeds max ${MAX_LENGTH[over[0]]} chars (got ${fields[over[0]].length})`);

    const isQuestion = /^\/question\/?$/.test(pathname) || /^\/question\/[^/]+\/?$/.test(pathname);
    const isCreate = method === "POST" && /^\/question\/?$/.test(pathname);
    const isAnswer = method === "POST" && /^\/question\/[^/]+\/answer\/?$/.test(pathname);

    if (isQuestion && (isCreate || fields.option !== undefined)) {
      if (!Array.isArray(fields.option))
        throw new Error(`options:must-be-array (expected ${OPTION_LIMITS.minOptionCount}-${OPTION_LIMITS.maxOptionCount} options)`);
      if (fields.option.length < OPTION_LIMITS.minOptionCount || fields.option.length > OPTION_LIMITS.maxOptionCount) {
        throw new Error(`options:count:${fields.option.length} (must have ${OPTION_LIMITS.minOptionCount}-${OPTION_LIMITS.maxOptionCount} options)`);
      }
      const emptyIndex = fields.option.findIndex((option) => typeof option !== "string" || !option.trim());
      if (emptyIndex >= 0) throw new Error(`options:empty-at-index-${emptyIndex + 1}`);
      if (new Set(fields.option.map((option) => option.trim().toLowerCase())).size !== fields.option.length) {
        throw new Error(`options:duplicate-values-detected`);
      }
      const longIndex = fields.option.findIndex(
        (option) => option.length > OPTION_LIMITS.maxCharsPerOption || option.trim().split(/\s+/).length > OPTION_LIMITS.maxWordsPerOption
      );
      if (longIndex >= 0) {
        const opt = fields.option[longIndex];
        const wordCount = opt.trim().split(/\s+/).length;
        throw new Error(
          `options:length:option-${longIndex + 1}-too-long (got ${wordCount} words, ${opt.length} chars; max ${OPTION_LIMITS.maxWordsPerOption} words, ${OPTION_LIMITS.maxCharsPerOption} chars)`
        );
      }
    }

    if (isAnswer) {
      if (typeof fields.option !== "string" || !fields.option.trim()) throw new Error(`option:required (answer option text must not be empty)`);
      const wordCount = fields.option.trim().split(/\s+/).length;
      if (fields.option.length > OPTION_LIMITS.maxCharsPerOption || wordCount > OPTION_LIMITS.maxWordsPerOption) {
        throw new Error(
          `option:too-long (got ${wordCount} words, ${fields.option.length} chars; max ${OPTION_LIMITS.maxWordsPerOption} words, ${OPTION_LIMITS.maxCharsPerOption} chars)`
        );
      }
      if (fields.answer != null && String(fields.answer).trim()) throw new Error(`option-only (long-text answer field is disallowed; use option only)`);
    }

    return null;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[ERROR] Invalid action: ${message}`, { method, pathname, body });
    return message;
  }
};

export function withAnswerDuration(action, elapsedMs: number) {
  if (action.method !== "POST" || !/^\/question\/[^/]+\/answer\/?$/.test(action.path ?? "")
    || !action.body || typeof action.body !== "object" || Array.isArray(action.body)) return action;
  return { ...action, body: { ...action.body, duration: Math.max(0, Math.round(elapsedMs)) } };
}

export function repeatedQuestionReason(method: string, pathname: string, body, questions) {
  if (method !== "POST" || !/^\/question\/?$/.test(pathname) || typeof body?.questionText !== "string") return null;
  const normalize = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const proposed = normalize(body.questionText);
  const existing = questions.find(question => proposed && normalize(question.text ?? question.questionText ?? "") === proposed);
  return existing ? `question:already-visible:${existing.id}; ask a specific new follow-up instead` : null;
}
