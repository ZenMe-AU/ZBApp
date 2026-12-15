/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { DefaultAzureCredential, getBearerTokenProvider } from "@azure/identity";
import { RequestError } from "./repository.ts";
import type { BuddyAvailability, BuddyTokenUsage } from "./contracts.ts";

export interface BuddyProvider { complete(system: string, input: unknown, reportUsage?: (usage: BuddyTokenUsage) => void): Promise<unknown> }
type Settings = { url: string; model: string; key: string; timeout: number; contextWindow?: number };

const isAzure = (hostname: string) => /\.(openai|services\.ai)\.azure\.com$/.test(hostname);
const azureToken = getBearerTokenProvider(new DefaultAzureCredential(), "https://cognitiveservices.azure.com/.default");

export function buddySettings(env: NodeJS.ProcessEnv = process.env): Settings {
  if (env.QFF_AI_MODE !== "live") throw new RequestError(503, "Buddy is not connected on this workstation. Configure the AI connection to start chatting.");
  let url: URL;
  try { url = new URL(env.LLM_BASE_URL || ""); } catch { throw new RequestError(503, "The workstation AI endpoint is not configured correctly."); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!(url.protocol === "https:" || (loopback && url.protocol === "http:")) || url.username || url.password || url.search || url.hash) {
    throw new RequestError(503, "The workstation AI endpoint must use HTTPS, or HTTP on loopback, without URL credentials or query parameters.");
  }
  const timeout = Number(env.LLM_TIMEOUT_MS || "30000");
  if (!Number.isInteger(timeout) || timeout < 1000 || timeout > 120000) throw new RequestError(503, "The workstation AI timeout must be between 1000 and 120000 milliseconds.");
  if (!env.LLM_MODEL?.trim() || (!loopback && !isAzure(url.hostname) && !env.LLM_API_KEY?.trim())) throw new RequestError(503, "The workstation AI model or API key is missing.");
  const base = url.href.replace(/\/+$/, "");
  const contextWindow = env.LLM_CONTEXT_WINDOW_TOKENS?.trim() ? Number(env.LLM_CONTEXT_WINDOW_TOKENS) : undefined;
  if (contextWindow !== undefined && (!Number.isSafeInteger(contextWindow) || contextWindow <= 0)) throw new RequestError(503, "The model context window must be a positive whole number of tokens.");
  return { url: base.endsWith("/chat/completions") ? base : `${base}/chat/completions`, model: env.LLM_MODEL.trim(), key: env.LLM_API_KEY?.trim() || "", timeout, contextWindow };
}

function reportedTokens(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export function buddyAvailability(env = process.env): BuddyAvailability {
  try { buddySettings(env); return { available: true }; }
  catch (error) { return { available: false, reason: (error as Error).message }; }
}

// Uses the project's existing OpenAI-compatible wire format and workstation keys.
// Kept separate from dashboard orchestration: no strict-schema requirement or raw
// provider errors, and a bounded response/timeout for this interactive workflow.
export function openAICompatibleBuddy(env = process.env, fetchFn: typeof fetch = fetch, token = azureToken): BuddyProvider {
  const settings = buddySettings(env);
  // Keep paid provider replies short and machine-readable.
  const hostname = new URL(settings.url).hostname;
  const budget = hostname === "api.deepseek.com"
    ? { thinking: { type: "disabled" }, max_tokens: 1536, response_format: { type: "json_object" } }
    : hostname === "generativelanguage.googleapis.com"
      ? { reasoning_effort: settings.model.startsWith("gemini-2.5-") ? "none" : "low", max_tokens: 1536, response_format: { type: "json_object" } }
    : {};
  return { async complete(system, input, reportUsage) {
    reportUsage?.({ model: settings.model, context_window_tokens: settings.contextWindow });
    const key = settings.key || (isAzure(hostname) ? await token().catch(() => { throw new RequestError(503, "Buddy could not sign in to Azure. Run az login on this workstation, then retry."); }) : "");
    try {
      const response = await fetchFn(settings.url, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(settings.timeout),
        headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({ model: settings.model, ...budget, messages: [{ role: "system", content: system }, { role: "user", content: JSON.stringify(input) }] }),
      });
      if (!response.ok) {
        let detail = "";
        if (response.status === 400 || response.status === 413) {
          const reader = response.body?.getReader();
          if (reader) {
            let size = 0;
            try { while (size < 4096) { const { value, done } = await reader.read(); if (done) break; detail += Buffer.from(value.subarray(0, 4096 - size)).toString("utf8"); size += value.byteLength; } }
            finally { await reader.cancel(); }
          }
        } else await response.body?.cancel();
        if (response.status === 413 || /context[_ -]?length|context window|maximum.*tokens|too many tokens/i.test(detail)) throw new RequestError(413, "The saved context exceeds this model's capacity. Your entry is saved; no context was silently dropped. Use a model with a larger context window.");
        throw new RequestError(502, "Buddy's AI connection returned an error. Try again shortly.");
      }
      const reader = response.body?.getReader();
      if (!reader) throw new RequestError(502, "Buddy received an empty response. Please try again.");
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 32 * 1024) { await reader.cancel(); throw new RequestError(502, "Buddy's response was too large. Please try a shorter message."); }
        chunks.push(value);
      }
      const envelope = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const usage = envelope?.usage;
      reportUsage?.({ model: settings.model, context_window_tokens: settings.contextWindow,
        input_tokens: reportedTokens(usage?.prompt_tokens), output_tokens: reportedTokens(usage?.completion_tokens),
        total_tokens: reportedTokens(usage?.total_tokens),
        cached_input_tokens: reportedTokens(usage?.prompt_tokens_details?.cached_tokens ?? usage?.prompt_cache_hit_tokens),
        reasoning_tokens: reportedTokens(usage?.completion_tokens_details?.reasoning_tokens) });
      if (envelope?.choices?.[0]?.finish_reason === "length") throw new RequestError(502, "Buddy reached its reply limit. Your entry is saved; try asking about one topic at a time.");
      const content = envelope?.choices?.[0]?.message?.content;
      if (typeof content !== "string") throw new Error("Missing content");
      return JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    } catch (error) {
      if (error instanceof RequestError) throw error;
      if (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) throw new RequestError(504, "Buddy took too long to respond. Your message is still here; please try again.");
      throw new RequestError(502, "Buddy couldn't read the AI response. Please try again.");
    }
  } };
}
