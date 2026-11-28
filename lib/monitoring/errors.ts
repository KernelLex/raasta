import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Error monitoring without a third party (BUILD.md Phase 12): server errors go to `app_errors` (admin dashboard).
 * Never stores request bodies, query strings, headers or anything that looks like an email or a phone number.
 */
export function scrub(message: string): string {
  return message
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\+?\d[\d\s-]{7,}\d/g, "[number]")
    .slice(0, 500);
}

export async function recordError(input: { kind: string; path?: string; method?: string; error: unknown }): Promise<void> {
  try {
    const message = scrub(input.error instanceof Error ? `${input.error.name}: ${input.error.message}` : String(input.error));
    const digest = typeof input.error === "object" && input.error !== null && "digest" in input.error ? String((input.error as { digest: unknown }).digest) : null;
    await createAdminClient()
      .from("app_errors")
      .insert({ kind: input.kind, path: input.path?.split("?")[0]?.slice(0, 300) ?? null, method: input.method ?? null, message, digest });
  } catch {
    // Monitoring must never break the request.
  }
}
