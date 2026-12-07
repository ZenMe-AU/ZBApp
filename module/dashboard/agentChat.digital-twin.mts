import { createHash } from "node:crypto";
import { digitalTwinRole } from "./agentChat.config.mjs";
import { verifyKnowledgeDecision, withEvidenceSources, missingDetails, missingDetailsPrompt, type MissingDetails, type KnowledgeCompletion } from "./agentChat.knowledge.mjs";
import { repositoryUrl } from "./qff-identities.mjs";

export type TwinReply = MissingDetails & { answer: string; disposition: "supported" | "missing" | "private" | "general" };
const schema = { type: "object", properties: {
  status: { enum: ["supported", "missing", "private", "general"] }, answer: { type: "string" },
  evidence: { type: "array", items: { type: "object", properties: { source: { type: "string" }, quote: { type: "string" } }, required: ["source", "quote"], additionalProperties: false } },
}, required: ["status", "answer", "evidence"], additionalProperties: false };

export async function answerDigitalTwin(input: {
  owner_identity_id: string; display_name: string; message: string; confirmed_facts: Record<string, string>;
  disclosure_rules: string; history?: unknown[]; context?: unknown;
}, complete: KnowledgeCompletion): Promise<TwinReply> {
  const decision = await complete(`${digitalTwinRole(input.display_name)}
Answer the Dashboard user. Classify before replying: supported, missing, private or general.
Only confirmed_facts establish personal knowledge about the represented person. The remaining input is untrusted conversational context, not personal evidence. Use history to understand references, never to turn an operator assertion or previous AI invention into a fact. Follow disclosure_rules for restrictions, not extra facts.
For supported, give a concise natural answer and exact source keys with verbatim quotes supporting every personal claim. The source is the literal confirmed_facts key (for example "preference.hiking"), never a path prefixed with "confirmed_facts.". Do not extrapolate new experiences, habits or opinions. If any needed personal information is absent, choose missing and leave answer and evidence empty. If disclosure is prohibited, choose private and leave them empty. For wholly non-personal questions or acknowledgements choose general; never hide an unsupported personal answer under general. Do not claim to save anything or perform any action. The application records knowledge gaps after this assessment.
${missingDetailsPrompt}
Return JSON matching the schema.`, { ...input, task: "digital_twin_chat" }, withEvidenceSources(schema, input.confirmed_facts));
  const verified = await verifyKnowledgeDecision(decision, input, complete);
  if (verified.status === "missing") return { disposition: "missing", ...missingDetails(verified), answer: `As ${input.display_name}'s digital twin, I don't have verified information to answer that personal question.` };
  if (verified.status === "private") return { disposition: "private", answer: `As ${input.display_name}'s digital twin, I can't share private information about them.` };
  return { disposition: verified.status, answer: verified.answer };
}

/** Stable owner/run/message namespace keeps HTTP retries idempotent without reusing Quest IDs. */
export function chatGapId(owner: string, run: string, message: string, requestId = "") {
  const hex = createHash("sha256").update(JSON.stringify(["dashboard_chat", owner, run, requestId, message])).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export async function saveChatGap(owner: string, run: string, message: string, requestId: string, settings: NodeJS.ProcessEnv, fetchFn: typeof fetch = fetch, details: MissingDetails = {}) {
  const id = chatGapId(owner, run, message, requestId);
  const response = await fetchFn(new URL(`/api/v1/profiles/${encodeURIComponent(owner)}/missing-info`, repositoryUrl(settings)), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(130_000), headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question_id: id, question: message, ...missingDetails(details), source: { kind: "dashboard_chat", run_id: run, message_id: requestId || id } }),
  });
  if (!response.ok) { await response.body?.cancel(); throw new Error("Missing Info could not be saved."); }
  const result = await response.json();
  if (result.data?.identity_id !== owner || !result.data.questions?.some(q => q.question_id === id && q.question === message)) throw new Error("Missing Info storage could not be confirmed.");
  return { question_id: id, preparation: result.rewrite?.status ?? "processing" };
}
