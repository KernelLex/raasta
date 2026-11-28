import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Postgres fixed-window limiter for server actions that don't call AI but hit outside services or write a lot
 * (BUILD.md §16). AI calls are limited inside checkQuota. Fails open if the limiter itself is unavailable.
 */
export async function withinRateLimit(key: string, limit: number, windowSeconds = 60): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("rate_limit_hit", { p_key: key, p_limit: limit, p_window_seconds: windowSeconds });
  return error ? true : data !== false;
}

export const RATE_LIMITED = "You're going a bit fast. Wait a minute and try again.";
