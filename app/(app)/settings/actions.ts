"use server";

import { revalidatePath } from "next/cache";
import { EVENTS, inngest } from "@/inngest/client";
import { requireUser } from "@/lib/auth/roles";
import { preferencesSchema } from "@/lib/preferences/schema";
import { savePreferences } from "@/lib/preferences/store";
import { createClient } from "@/lib/supabase/server";

export type SavePrefsResult = { ok: true } | { ok: false; error: string; issues?: { path: string; message: string }[] };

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
  await inngest.send([
    ...parsed.data.target_titles.slice(0, 3).map((role) => ({ name: EVENTS.pulseRequested, data: { role, country } })),
    { name: EVENTS.jobsMatchUser, data: { userId: user.id } }, // refresh the job feed
  ]);
  revalidatePath("/dashboard");
  revalidatePath("/settings");
  return { ok: true };
}
