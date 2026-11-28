import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { recordError } from "@/lib/monitoring/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { extensionTokenSchema } from "./contract";
import { hashExtensionToken } from "./token";

/**
 * Bearer-token auth for /api/extension/* (BUILD.md §12.3, DECISIONS D-016).
 * The extension has no Supabase session, so after the token is verified the handler gets the secret-key
 * client plus the verified userId. EVERY query in an extension handler must be scoped to that userId.
 */
export type ExtensionContext = { userId: string; db: SupabaseClient<Database>; request: Request };

export const EXTENSION_RATE_LIMIT = { perMinute: 120 };

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "private, no-store" } });
export const fail = (error: string, status: number) => json({ error }, status);

export function withExtension<P>(handler: (ctx: ExtensionContext, params: P) => Promise<Response>) {
  return async (request: Request, route: { params: Promise<P> }): Promise<Response> => {
    const header = request.headers.get("authorization") ?? "";
    const token = extensionTokenSchema.safeParse(header.replace(/^Bearer\s+/i, ""));
    if (!token.success) return fail("Connect the extension with a token from Raasta → Settings.", 401);

    const db = createAdminClient();
    const hash = hashExtensionToken(token.data);
    const { data: userId } = await db.rpc("extension_token_user", { p_hash: hash });
    if (!userId) return fail("This token was revoked or doesn't exist. Create a new one in Raasta → Settings.", 401);

    const { data: allowed } = await db.rpc("rate_limit_hit", { p_key: `ext:${hash.slice(0, 32)}`, p_limit: EXTENSION_RATE_LIMIT.perMinute, p_window_seconds: 60 });
    if (allowed === false) return fail("Too many requests. Wait a minute and try again.", 429);

    try {
      return await handler({ userId, db, request }, await route.params);
    } catch (err) {
      // No request bodies or user data in logs.
      console.error("extension api error", err instanceof Error ? err.name : "unknown");
      await recordError({ kind: "extension", path: new URL(request.url).pathname, method: request.method, error: err });
      return fail("Something went wrong. Please try again.", 500);
    }
  };
}

/** Parses a JSON body with the shared contract; returns a 400 response on bad input. */
export async function readBody<T extends z.ZodType>(request: Request, schema: T): Promise<{ ok: true; data: z.infer<T> } | { ok: false; response: Response }> {
  const raw = await request.json().catch(() => null);
  const parsed = schema.safeParse(raw);
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, response: fail("Something's off with that request.", 400) };
}
