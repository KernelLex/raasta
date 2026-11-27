import type { z } from "zod";

export type Provider = "anthropic" | "xai";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
export type ServerTool = "web_search" | "web_fetch" | "x_search";

export type ModelRoute = {
  provider: Provider;
  model: string;
  maxTokens: number;
  effort?: Effort;
  tools?: ServerTool[];
  /** Per-call cap on server tool uses (web_search max_uses etc.). */
  maxToolUses?: number;
};

export type RouteConfig = ModelRoute & {
  /** Used when the primary provider fails (after SDK retries) or is disabled. */
  fallback?: ModelRoute;
};

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type AIRequest = {
  system: string;
  /** Put cache_control on the system prompt (prompt caching, BUILD.md §8.2). */
  cacheSystem?: boolean;
  messages: ChatMessage[];
  /** ISO country for web_search user_location. Never put user PII here. */
  country?: string;
};

export type UsageCounts = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  webSearches: number;
  webFetches: number;
  xPosts: number;
};

export type ProviderResult = {
  text: string;
  /** The model that actually answered (may differ after a server-side fallback). */
  model: string;
  usage: UsageCounts;
  stopReason: string | null;
  refusalCategory?: string | null;
};

export type ProviderCall = (route: ModelRoute, request: AIRequest, schema?: z.ZodType) => Promise<ProviderResult>;

export const emptyUsage = (): UsageCounts => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  webSearches: 0,
  webFetches: 0,
  xPosts: 0,
});
