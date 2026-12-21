export interface UsageTokens {
  model?: string; input_tokens?: number; output_tokens?: number; total_tokens?: number;
  cached_input_tokens?: number; reasoning_tokens?: number; context_window_tokens?: number;
  cost_min_usd?: number; cost_max_usd?: number; priced_calls?: number;
}
export function normalizeUsage(raw?: unknown): UsageTokens;
export function estimateCost(tokens: UsageTokens, endpoint: string, model: string, configured?: string): { cost_min_usd?: number; cost_max_usd?: number; priced_calls?: number };
export function summarizeCalls(calls: UsageTokens[]): UsageTokens & { model: string; ai_calls: number; metered_calls: number; priced_calls: number };
