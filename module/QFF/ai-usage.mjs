// Prices verified 2026-12-20: https://api-docs.deepseek.com/quick_start/pricing/
// Store a range because peak pricing also depends on Chinese public holidays.
// A matching deployment tariff can override this via QFF_MODEL_PRICING_JSON.
const count = v => Number.isSafeInteger(v) && v >= 0 ? v : undefined;
export function normalizeUsage(raw = {}) {
  raw ??= {};
  const input = count(raw.prompt_tokens ?? raw.input_tokens), output = count(raw.completion_tokens ?? raw.output_tokens);
  return {
    input_tokens: input, output_tokens: output,
    total_tokens: count(raw.total_tokens) ?? (input !== undefined && output !== undefined ? input + output : undefined),
    cached_input_tokens: count(raw.prompt_tokens_details?.cached_tokens ?? raw.prompt_cache_hit_tokens ?? raw.input_tokens_details?.cached_tokens),
    reasoning_tokens: count(raw.completion_tokens_details?.reasoning_tokens ?? raw.output_tokens_details?.reasoning_tokens),
  };
}
export function estimateCost(tokens, endpoint, model, configured) {
  if (tokens.input_tokens === undefined || tokens.output_tokens === undefined) return {};
  let hostname; try { hostname = new URL(endpoint).hostname; } catch { return {}; }
  let rates;
  if (configured) {
    try { rates = JSON.parse(configured).find(r => r.hostname === hostname && r.model === model); } catch { return {}; }
    if (!rates || !['input', 'output', 'cached'].every(k => Number.isFinite(rates[k]) && rates[k] >= 0)) return {};
  } else if (hostname === 'api.deepseek.com' && model === 'deepseek-flash') {
    rates = { input: 0.15, output: 0.6, cached: 0.003, peak_multiplier: 2 };
  } else if (hostname === 'api.deepseek.com' && model === 'deepseek-v4-pro') {
    rates = { input: 0.66, output: 1.98, cached: 0.022, peak_multiplier: 2 };
  } else return {};
  const cached = tokens.cached_input_tokens;
  if (cached !== undefined && cached > tokens.input_tokens) return {};
  // When cache usage is absent, bound the estimate instead of assuming no hits.
  const cost = hit => ((tokens.input_tokens - hit) * rates.input + hit * rates.cached + tokens.output_tokens * rates.output) / 1e6;
  const multiplier = rates.peak_multiplier ?? 1;
  if (!Number.isFinite(multiplier) || multiplier < 1) return {};
  const low = cached === undefined ? Math.min(cost(0), cost(tokens.input_tokens)) : cost(cached);
  const high = cached === undefined ? Math.max(cost(0), cost(tokens.input_tokens)) : cost(cached);
  return { cost_min_usd: low, cost_max_usd: high * multiplier, priced_calls: 1 };
}
export function summarizeCalls(calls) {
  const result = { model: calls.at(-1)?.model || 'Not reported', ai_calls: calls.length,
    metered_calls: calls.filter(c => c.total_tokens !== undefined).length,
    priced_calls: calls.filter(c => c.cost_min_usd !== undefined).length };
  for (const key of ['input_tokens', 'output_tokens', 'total_tokens', 'cached_input_tokens', 'reasoning_tokens', 'cost_min_usd', 'cost_max_usd']) {
    const known = calls.filter(c => c[key] !== undefined);
    if (known.length) result[key] = known.reduce((sum, c) => sum + c[key], 0);
  }
  if (calls.length === 1 && calls[0].context_window_tokens !== undefined) result.context_window_tokens = calls[0].context_window_tokens;
  return result;
}
