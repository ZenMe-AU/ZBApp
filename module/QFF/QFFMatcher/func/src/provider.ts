/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { normalizeUsage, estimateCost } from "../../../ai-usage.mjs";
import { DefaultAzureCredential, getBearerTokenProvider } from "@azure/identity";
import { jsonBody } from "./http.ts";
import { record, text, MatcherError } from "./contracts.ts";
export interface MatchingProvider { complete(system: string, input: unknown): Promise<unknown> }
const isAzure = (hostname: string) => /\.(openai|services\.ai)\.azure\.com$/.test(hostname);
const azureToken = getBearerTokenProvider(new DefaultAzureCredential(), "https://cognitiveservices.azure.com/.default");
function settings(env: NodeJS.ProcessEnv) {
  if (env.MATCHER_AI_MODE !== "live") throw new MatcherError(503, "The Matcher AI connection is disabled. Configure Matcher's local settings to explore responses.");
  let url: URL;
  try { url = new URL(env.MATCHER_LLM_BASE_URL || ""); } catch { throw new MatcherError(503, "Configure Matcher's AI endpoint."); }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!(url.protocol === "https:" || (local && url.protocol === "http:")) || url.username || url.password || url.search || url.hash) throw new MatcherError(503, "Matcher needs an HTTPS AI endpoint, or HTTP on loopback, without URL credentials.");
  const timeout = Number(env.MATCHER_LLM_TIMEOUT_MS || "60000");
  if (!Number.isInteger(timeout) || timeout < 1000 || timeout > 120000 || !env.MATCHER_LLM_MODEL?.trim() || (!local && !isAzure(url.hostname) && !env.MATCHER_LLM_API_KEY?.trim())) throw new MatcherError(503, "Check Matcher's model, API key and timeout (1000–120000 ms).");
  const base = url.href.replace(/\/+$/, "");
  return { endpoint: base.endsWith("/chat/completions") ? base : `${base}/chat/completions`, hostname: url.hostname, model: env.MATCHER_LLM_MODEL.trim(), key: env.MATCHER_LLM_API_KEY?.trim(), timeout };
}
export function matchingAvailability(env = process.env) {
  try { settings(env); return { available: true }; }
  catch (error) { return { available: false, reason: (error as Error).message }; }
}
// Matcher owns its provider settings; no keys or source payloads are returned to callers.
export function matchingProvider(env = process.env, fetchFn: typeof fetch = fetch, onUsage?: (usage: Record<string, number>) => void, token = azureToken): MatchingProvider {
  const config = settings(env);
  return { async complete(system, input) {
    const serialized = JSON.stringify(input);
    if (Buffer.byteLength(serialized) > 512 * 1024) throw new MatcherError(413, "This matching context is too large. No source information was silently dropped.");
    const key = config.key || (isAzure(config.hostname) ? await token().catch(() => { throw new MatcherError(503, "Matcher could not sign in to Azure. Run az login, then retry."); }) : "");
    try {
      const response = await fetchFn(config.endpoint, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(config.timeout),
        headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({ model: config.model, max_tokens: record(input) && typeof input.definition === "string" ? 8192 : 2048, response_format: { type: "json_object" },
          ...(config.hostname === "api.deepseek.com" ? { thinking: { type: "disabled" }, temperature: 0 } : {}),
          ...(config.hostname === "generativelanguage.googleapis.com" ? { reasoning_effort: config.model.startsWith("gemini-2.5-") ? "none" : "low" } : {}),
          messages: [{ role: "system", content: system }, { role: "user", content: serialized }] }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        const message = response.status === 429 ? "The Matcher AI provider rate or quota limit was reached. Wait or check your quota before retrying."
          : [401, 403].includes(response.status) ? "The Matcher AI provider rejected access. Check the API key and model permissions."
          : response.status >= 500 ? "The Matcher AI provider is temporarily unavailable. Please retry later."
          : "The Matcher AI connection returned an error. Please retry.";
        throw new MatcherError(502, message);
      }
      const envelope = await jsonBody(response.body, 256 * 1024);
      // Keep provider-reported usage even when the generated assessment fails validation.
      if (record(envelope) && record(envelope.usage)) {
        const usage: Record<string, number> = {};
        const normalized = normalizeUsage(envelope.usage);
        for (const [key, value] of Object.entries({ prompt_tokens: normalized.input_tokens, completion_tokens: normalized.output_tokens, total_tokens: normalized.total_tokens, cached_input_tokens: normalized.cached_input_tokens })) {
          if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) usage[key] = value;
        }
        Object.assign(usage, estimateCost(normalized, config.endpoint, config.model, env.QFF_MODEL_PRICING_JSON));
        if (normalized.total_tokens !== undefined) usage.metered_calls = 1;
        if (Object.keys(usage).length) onUsage?.(usage);
      }
      if (!record(envelope) || !Array.isArray(envelope.choices)) throw new Error();
      const choice = envelope.choices[0];
      if (!record(choice) || choice.finish_reason === "length" || !record(choice.message) || !(text(choice.message.content) && choice.message.content.length <= 128000)) throw new Error();
      return JSON.parse(choice.message.content.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    } catch (error) {
      if (error instanceof MatcherError) throw error;
      if (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) throw new MatcherError(504, "The Matcher took too long to respond. Please retry.");
      throw new MatcherError(502, "The Matcher could not read the AI response. Please retry.");
    }
  } };
}
