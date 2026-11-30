"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { EVENTS } from "@/inngest/client";
import { deleteAccount } from "@/lib/account/data";
import { requireUser } from "@/lib/auth/roles";
import { generateExtensionToken } from "@/lib/extension/token";
import { RATE_LIMITED, withinRateLimit } from "@/lib/rate-limit";
import { preferencesSchema } from "@/lib/preferences/schema";
import { savePreferences } from "@/lib/preferences/store";
import { createClient } from "@/lib/supabase/server";
import { startRematch } from "@/lib/jobs/match-task";

export type SavePrefsResult = { ok: true; note?: string } | { ok: false; error: string; issues?: { path: string; message: string }[] };

/** Saves job preferences and starts (cached, shared) market research for the target roles. */
export async function savePreferencesAction(input: { prefs: unknown; mode: "onboarding" | "settings" }): Promise<SavePrefsResult> {
  const user = await requireUser();
  const parsed = preferencesSchema.safeParse(input.prefs);
  if (!parsed.success) {
    return {
      ok: false,
      error: "A few fields need attention.",
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    };
  }
  const supabase = await createClient();
  try {
    await savePreferences(supabase, user.id, parsed.data);
  } catch {
    return { ok: false, error: "We couldn't save your preferences. Please try again." };
  }
  if (input.mode === "onboarding") {
    await supabase.from("profiles").update({ onboarding_step: "done" }).eq("id", user.id);
  }
  // Market research per target role (shared 7-day cache; repeats are dropped by the function).
  const country = parsed.data.countries[0];
  // Fresh matches (the pages show progress until they're in). The preferences are saved either way.
  const started = await startRematch(
    user.id,
    parsed.data.target_titles.slice(0, 3).map((role) => ({ name: EVENTS.pulseRequested, data: { role, country } })),
  );
  revalidatePath("/dashboard");
  revalidatePath("/settings");
  return started ? { ok: true } : { ok: true, note: "Preferences saved. Your job matches will refresh a little later." };
}

const MAX_ACTIVE_TOKENS = 5;

export type CreateTokenResult = { ok: true; token: string; id: string } | { ok: false; error: string };

/** "Generate extension token" (BUILD.md §12.3): the token is returned once; only its SHA-256 hash is stored. */
export async function createExtensionTokenAction(label: string): Promise<CreateTokenResult> {
  const user = await requireUser();
  if (!(await withinRateLimit(`ext-token:${user.id}`, 5))) return { ok: false, error: RATE_LIMITED };
  const supabase = await createClient();
  const { count } = await supabase.from("extension_tokens").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("revoked_at", null);
  if ((count ?? 0) >= MAX_ACTIVE_TOKENS) return { ok: false, error: `You can have ${MAX_ACTIVE_TOKENS} active tokens. Revoke one first.` };
  const { token, hash } = generateExtensionToken();
  const name = label.trim().slice(0, 60) || "Chrome";
  const { data, error } = await supabase.from("extension_tokens").insert({ user_id: user.id, token_hash: hash, label: name }).select("id").single();
  if (error || !data) return { ok: false, error: "We couldn't create a token. Please try again." };
  revalidatePath("/settings");
  return { ok: true, token, id: data.id };
}

export async function revokeExtensionTokenAction(id: string) {
  const user = await requireUser();
  const supabase = await createClient();
  await supabase.from("extension_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", z.uuid().parse(id)).eq("user_id", user.id);
  revalidatePath("/settings");
}

/** Daily "new jobs for you" email (BUILD.md §12 Phase 12): opt-in only. */
export async function setEmailDigest(on: boolean) {
  const user = await requireUser();
  const supabase = await createClient();
  await supabase.from("profiles").update({ email_digest: z.boolean().parse(on) }).eq("id", user.id);
  revalidatePath("/settings");
}

/** Settings → "Delete my account": the user types their email to confirm. Files first, then the account. */
export async function deleteAccountAction(confirmEmail: string): Promise<{ ok: false; error: string } | never> {
  const user = await requireUser();
  if (confirmEmail.trim().toLowerCase() !== (user.email ?? "").toLowerCase()) return { ok: false, error: "Type your email exactly as shown to confirm." };
  try {
    await deleteAccount(user.id);
  } catch {
    return { ok: false, error: "We couldn't delete your account. Please try again, or contact us." };
  }
  await (await createClient()).auth.signOut();
  redirect("/?deleted=1");
}
