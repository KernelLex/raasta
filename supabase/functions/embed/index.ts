// Embeddings with Supabase's built-in gte-small model (384 dims, no extra key). BUILD.md §3, §9.3 step 5.
// Called server-to-server only; protected by a shared secret header (new API keys aren't JWTs).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const session = new Supabase.ai.Session("gte-small");
const MAX_ITEMS = 64;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  if (req.headers.get("x-embed-secret") !== Deno.env.get("EMBED_SECRET")) return new Response("forbidden", { status: 403 });

  let input: unknown;
  try {
    input = (await req.json()).input;
  } catch {
    return new Response("bad json", { status: 400 });
  }
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_ITEMS || !input.every((t) => typeof t === "string")) {
    return new Response(`input must be 1-${MAX_ITEMS} strings`, { status: 400 });
  }

  const embeddings: number[][] = [];
  for (const text of input as string[]) {
    embeddings.push((await session.run(text.slice(0, 2000), { mean_pool: true, normalize: true })) as number[]);
  }
  return Response.json({ embeddings });
});
