import type { TwinProgress } from "./contracts.ts";
import { completeWithIdtTools } from "qff-idt-mcp";
/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { DefaultAzureCredential, getBearerTokenProvider } from "@azure/identity";
import { jsonBody, record, text, TwinError } from "./http.ts";
export interface TwinProvider { complete(system: string, input: unknown): Promise<unknown> }
const isAzure = (hostname: string) => /\.(openai|services\.ai)\.azure\.com$/.test(hostname);
const azureToken = getBearerTokenProvider(new DefaultAzureCredential(), "https://cognitiveservices.azure.com/.default");
function settings(env: NodeJS.ProcessEnv) {
  if (env.IDT_AI_MODE !== "live") throw new TwinError(503, "The digital twin AI connection is disabled. Configure IDT's local settings to explore responses.");
  let url: URL;
  try { url = new URL(env.IDT_LLM_BASE_URL || ""); } catch { throw new TwinError(503, "Configure IDT's AI endpoint."); }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!(url.protocol === "https:" || (local && url.protocol === "http:")) || url.username || url.password || url.search || url.hash) throw new TwinError(503, "IDT needs an HTTPS AI endpoint, or HTTP on loopback, without URL credentials.");
  const timeout = Number(env.IDT_LLM_TIMEOUT_MS || "60000");
  if (!Number.isInteger(timeout) || timeout < 1000 || timeout > 120000 || !env.IDT_LLM_MODEL?.trim() || (!local && !isAzure(url.hostname) && !env.IDT_LLM_API_KEY?.trim())) throw new TwinError(503, "Check IDT's model, API key and timeout (1000–120000 ms).");
  const base = url.href.replace(/\/+$/, "");
  return { endpoint: base.endsWith("/chat/completions") ? base : `${base}/chat/completions`, hostname: url.hostname, model: env.IDT_LLM_MODEL.trim(), key: env.IDT_LLM_API_KEY?.trim(), timeout };
}
export function twinAvailability(env = process.env) {
  try { settings(env); return { available: true }; }
  catch (error) { return { available: false, reason: (error as Error).message }; }
}
// This transport belongs to IDT; it never invokes Buddy or loads Buddy configuration/state.
export function twinProvider(env = process.env, fetchFn: typeof fetch = fetch, token = azureToken, onProgress: (event: TwinProgress) => void = () => {}): TwinProvider {
  const config = settings(env);
  return { async complete(system, input) {
    onProgress({ stage: record(input) && "candidate" in input ? "reviewing" : "generating" });
    const serialized = JSON.stringify(input);
    if (Buffer.byteLength(serialized) > 512 * 1024) throw new TwinError(413, "This twin context is too large. No source information was silently dropped.");
    const key = config.key || (isAzure(config.hostname) ? await token().catch(() => { throw new TwinError(503, "IDT could not sign in to Azure. Run az login, then retry."); }) : "");
    try {
      if (env.IDT_MCP_ENABLED === "1" && record(input) && Array.isArray(input.sources) && !("candidate" in input)) {
        const signal = AbortSignal.timeout(config.timeout);
        return await completeWithIdtTools(system, input, async (messages, tools, callSignal) => {
          const response = await fetchFn(config.endpoint, {
            method: "POST", redirect: "error", signal: callSignal,
            headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
            body: JSON.stringify({ model: config.model, max_tokens: 2048, tools, tool_choice: "auto",
              parallel_tool_calls: false, messages }),
          });
          if (!response.ok) { await response.body?.cancel(); throw new TwinError(502, "The digital twin model request failed."); }
          const data = await jsonBody(response.body, 64 * 1024);
          if (!record(data) || !Array.isArray(data.choices)) throw Error();
          const choice = data.choices[0];
          if (!record(choice) || !["stop", "tool_calls"].includes(choice.finish_reason as string)) throw Error();
          return choice.message;
        }, signal, event => {
          console.info("[IDT MCP]", event);
          // Do not forward arbitrary model-supplied tool names to the browser.
          onProgress({ stage: "tool", ...event, tool: ["read_profile", "read_preferences", "read_observations"].includes(event.tool) ? event.tool : "unavailable_tool" });
          if (event.status === "ok") onProgress({ stage: "generating" });
        }, env);
      }
      const response = await fetchFn(config.endpoint, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(config.timeout),
        headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({ model: config.model, max_tokens: 2048, response_format: { type: "json_object" },
          ...(config.hostname === "api.deepseek.com" ? { thinking: { type: "disabled" } } : {}),
          ...(config.hostname === "generativelanguage.googleapis.com" ? { reasoning_effort: config.model.startsWith("gemini-2.5-") ? "none" : "low" } : {}),
          messages: [{ role: "system", content: system }, { role: "user", content: serialized }] }),
      });
      if (!response.ok) { await response.body?.cancel(); throw new TwinError(502, "The digital twin AI connection returned an error. Please retry."); }
      const envelope = await jsonBody(response.body, 64 * 1024);
      if (!record(envelope) || !Array.isArray(envelope.choices)) throw new Error();
      const choice = envelope.choices[0];
      if (!record(choice) || choice.finish_reason === "length" || !record(choice.message) || !text(choice.message.content, 32000)) throw new Error();
      return JSON.parse(choice.message.content.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    } catch (error) {
      if (error instanceof TwinError) throw error;
      if (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) throw new TwinError(504, "The digital twin took too long to respond. Please retry.");
      throw new TwinError(502, "The digital twin could not read the AI response. Please retry.");
    }
  } };
}
