import "server-only";
import { z } from "zod";

/** Empty strings in .env files mean "not set". */
const optionalString = z.preprocess((v) => (v === "" ? undefined : v), z.string().optional());
const flag = (fallback: boolean) =>
  z.preprocess((v) => (v === "" || v === undefined ? String(fallback) : v), z.enum(["true", "false"])).transform((v) => v === "true");
const usd = (fallback: number) =>
  z.preprocess((v) => (v === "" || v === undefined ? fallback : v), z.coerce.number().nonnegative());

export const serverEnvSchema = z
  .object({
    APP_URL: z.url().default("http://localhost:3000"),
    ADMIN_EMAILS: z
      .string()
      .default("")
      .transform((s) => s.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)),

    NEXT_PUBLIC_SUPABASE_URL: z.url(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
    SUPABASE_SECRET_KEY: z.string().min(1),

    ANTHROPIC_API_KEY: z.string().min(1),

    XAI_ENABLED: flag(false),
    XAI_API_KEY: optionalString,

    INNGEST_EVENT_KEY: optionalString,
    INNGEST_SIGNING_KEY: optionalString,

    EMBEDDINGS_PROVIDER: z.enum(["supabase", "voyage"]).default("supabase"),
    EMBED_FUNCTION_SECRET: optionalString,

    // Job data (Phase 3). Aggregators stay off until their keys exist.
    JSEARCH_PROVIDER: z.enum(["openwebninja", "rapidapi"]).default("openwebninja"),
    JSEARCH_API_KEY: optionalString,
    ADZUNA_APP_ID: optionalString,
    ADZUNA_APP_KEY: optionalString,
    /** Optional: raises the GitHub API limit from 60 to 5,000 requests an hour (Phase 11 import). */
    GITHUB_TOKEN: optionalString,
    /** Daily digest email (Phase 12). Without a key the digest job runs but sends nothing. */
    RESEND_API_KEY: optionalString,
    EMAIL_FROM: z.string().default("Raasta <digest@example.com>"),
    JSEARCH_DAILY_REQUEST_CAP: usd(500),
    ADZUNA_DAILY_REQUEST_CAP: usd(200),
    HARVESTER_USER_AGENT: z.string().default("RaastaBot/1.0 (+https://raasta.app/bot)"),
    VOYAGE_API_KEY: optionalString,

    // Harvester (Phase 3b, D-024): free sources only, AI on Groq's free plan. Without GROQ_API_KEY the harvester
    // still collects jobs that need no AI (ATS links, job APIs); posts that need reading wait.
    GROQ_API_KEY: optionalString,
    /** Tokens per Groq model per UTC day the harvester may use. The free plan allows about 200K; keep headroom. */
    HARVESTER_GROQ_DAILY_TOKENS: usd(150_000),
    /** Optional admin alerts when a source or parser breaks (a Telegram bot you own). */
    ALERT_TELEGRAM_BOT_TOKEN: optionalString,
    ALERT_TELEGRAM_CHAT_ID: optionalString,

    // Budgets (USD). See DECISIONS.md D-002.
    MONTHLY_AI_HARD_CAP_USD: usd(10),
    DAILY_GLOBAL_AI_BUDGET_USD: usd(1),
    FREE_USER_MONTHLY_AI_BUDGET_USD: usd(0.5),
    CLAUDE_WEB_SEARCH_DAILY_CAP: usd(10),
    /** System AI work with no user (market pulse, job extraction): daily budget. */
    SYSTEM_AI_DAILY_BUDGET_USD: usd(0.5),
    GROK_DAILY_SEARCH_CALL_CAP: usd(0),
  })
  .superRefine((e, ctx) => {
    if (e.XAI_ENABLED && !e.XAI_API_KEY) {
      ctx.addIssue({ code: "custom", path: ["XAI_API_KEY"], message: "required when XAI_ENABLED=true" });
    }
    if (e.EMBEDDINGS_PROVIDER === "voyage" && !e.VOYAGE_API_KEY) {
      ctx.addIssue({ code: "custom", path: ["VOYAGE_API_KEY"], message: "required when EMBEDDINGS_PROVIDER=voyage" });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** Parses an env source and throws one readable error listing every bad key. */
export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`Invalid environment variables (check .env.local):\n${lines.join("\n")}`);
  }
  return result.data;
}

let cached: ServerEnv | undefined;

/** Validated server env. Throws on first use if anything required is missing. */
export function env(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}
