import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { env } from "@/lib/env";
import { jsonInstruction } from "./json-schema";
import { emptyUsage, type ProviderCall, type ServerTool, type UsageCounts } from "./types";

/** Never fetched or searched directly (BUILD.md §8.2, §20). */
export const BLOCKED_DOMAINS = ["linkedin.com", "indeed.com", "naukri.com", "glassdoor.com", "glassdoor.co.in", "wellfound.com"];

/** Models that accept the server-side refusal fallback (`fallbacks: "default"`). */
const SERVER_FALLBACK_MODELS = new Set(["claude-sonnet-5-5", "claude-opus-5-5"]);
const MAX_PAUSE_TURNS = 5;

let client: Anthropic | undefined;
export function getAnthropicClient() {
  // maxRetries 3 = exponential backoff on 429/5xx (BUILD.md §8.4).
  client ??= new Anthropic({ apiKey: env().ANTHROPIC_API_KEY, maxRetries: 3 });
  return client;
}

/** Dynamic-filtering web tools exist on Sonnet/Opus 5.x; other models (Haiku) use the basic versions. */
const DYNAMIC_WEB_TOOLS = /^claude-(sonnet|opus|fable)-/;

function buildTools(model: string, tools: ServerTool[] | undefined, maxUses: number, country?: string): Anthropic.Beta.Messages.BetaToolUnion[] {
  const out: Anthropic.Beta.Messages.BetaToolUnion[] = [];
  const dynamic = DYNAMIC_WEB_TOOLS.test(model);
  for (const t of tools ?? []) {
    if (t === "web_search") {
      out.push({
        type: dynamic ? "web_search_20260209" : "web_search_20250305",
        name: "web_search",
        max_uses: maxUses,
        blocked_domains: BLOCKED_DOMAINS,
        ...(country ? { user_location: { type: "approximate" as const, country } } : {}),
      });
    } else if (t === "web_fetch") {
      out.push({ type: dynamic ? "web_fetch_20260209" : "web_fetch_20250910", name: "web_fetch", max_uses: maxUses, blocked_domains: BLOCKED_DOMAINS, max_content_tokens: 20_000 });
    }
    // x_search is Grok-only; Claude fallbacks simply don't get it.
  }
  return out;
}

function addUsage(total: UsageCounts, u: Anthropic.Beta.Messages.BetaUsage) {
  total.inputTokens += u.input_tokens;
  total.outputTokens += u.output_tokens;
  total.cacheReadTokens += u.cache_read_input_tokens ?? 0;
  total.cacheWriteTokens += u.cache_creation_input_tokens ?? 0;
  total.webSearches += u.server_tool_use?.web_search_requests ?? 0;
  total.webFetches += u.server_tool_use?.web_fetch_requests ?? 0;
}

export const callAnthropic: ProviderCall = async (route, request, schema) => {
  const anthropic = getAnthropicClient();
  const usage = emptyUsage();
  const tools = buildTools(route.model, route.tools, route.maxToolUses ?? 3, request.country);
  const useServerFallback = SERVER_FALLBACK_MODELS.has(route.model);
  const promptMode = Boolean(schema) && route.structured === "prompt";
  const systemText = promptMode && schema ? request.system + jsonInstruction(schema) : request.system;

  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = request.messages.map((m, i) => {
    if (i !== 0 || m.role !== "user" || !request.documents?.length) return { role: m.role, content: m.content };
    // PDFs go before the text so Claude reads layout + text natively (BUILD.md §8.2).
    const docs: Anthropic.Beta.Messages.BetaContentBlockParam[] = request.documents.map((d) => ({
      type: "document",
      source: { type: "base64", media_type: d.mediaType, data: d.base64 },
      ...(d.title ? { title: d.title } : {}),
    }));
    return { role: "user", content: [...docs, { type: "text", text: m.content }] };
  });
  let response: Anthropic.Beta.Messages.BetaMessage | undefined;
  const sources = new Map<string, string>();

  for (let turn = 0; turn < MAX_PAUSE_TURNS; turn++) {
    response = await anthropic.beta.messages.create({
      model: route.model,
      max_tokens: route.maxTokens,
      system: [
        {
          type: "text",
          text: systemText,
          ...(request.cacheSystem ? { cache_control: { type: "ephemeral" as const } } : {}),
        },
      ],
      messages,
      output_config: {
        ...(route.effort ? { effort: route.effort } : {}),
        ...(schema && !promptMode ? { format: zodOutputFormat(schema) } : {}),
      },
      ...(tools.length ? { tools } : {}),
      ...(useServerFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
    addUsage(usage, response.usage);
    for (const block of response.content) {
      if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
        for (const r of block.content) if (r.type === "web_search_result") sources.set(r.url, r.title);
      }
    }
    // Long server-tool turns pause; resend the assistant content unchanged to continue (BUILD.md §8.2).
    if (response.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: response.content });
  }

  if (!response) throw new Error("Anthropic returned no response");
  const text = response.content
    .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");

  return {
    text,
    model: response.model,
    usage,
    stopReason: response.stop_reason,
    refusalCategory: response.stop_details?.category ?? null,
    sources: [...sources].map(([url, title]) => ({ url, title })),
  };
};
