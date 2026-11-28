import "server-only";
import { z } from "zod";
import { env } from "@/lib/env";

/** Calls the `embed` edge function (gte-small, 384 dims; no AI cost). BUILD.md §9.3 step 5. */
const responseSchema = z.object({ embeddings: z.array(z.array(z.number()).length(384)) });
const CHUNK = 8; // the edge function has tight CPU limits (HTTP 546 above ~10 texts)

export async function embedTexts(texts: string[]): Promise<number[][]> {
  const e = env();
  if (!e.EMBED_FUNCTION_SECRET) throw new Error("EMBED_FUNCTION_SECRET is not set");
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += CHUNK) {
    const res = await fetch(`${e.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/embed`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "x-embed-secret": e.EMBED_FUNCTION_SECRET },
      body: JSON.stringify({ input: texts.slice(i, i + CHUNK).map((t) => t.slice(0, 1000) || " ") }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`embed function: HTTP ${res.status}`);
    out.push(...responseSchema.parse(await res.json()).embeddings);
  }
  return out;
}

/** pgvector literal for supabase-js inserts. */
export const toVector = (v: number[]) => `[${v.map((x) => x.toFixed(6)).join(",")}]`;
