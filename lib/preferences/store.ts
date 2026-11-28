import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { defaultPreferences, preferencesSchema, type Preferences } from "./schema";

type Client = SupabaseClient<Database>;

export async function loadPreferences(supabase: Client, userId: string): Promise<{ prefs: Preferences; saved: boolean }> {
  const { data } = await supabase.from("preferences").select("*").eq("user_id", userId).maybeSingle();
  if (!data) return { prefs: defaultPreferences(), saved: false };
  const parsed = preferencesSchema.safeParse({
    ...data,
    degree: data.degree ?? "",
    branch: data.branch ?? "",
    salary_currency: data.salary_currency ?? "INR",
    employment_types: data.employment_types ?? ["full_time"],
    industries: data.industries ?? [],
    open_to_relocate: data.open_to_relocate ?? false,
    needs_visa_sponsorship: data.needs_visa_sponsorship ?? false,
  });
  return { prefs: parsed.success ? parsed.data : defaultPreferences(), saved: true };
}

export async function savePreferences(supabase: Client, userId: string, prefs: Preferences) {
  const { error } = await supabase.from("preferences").upsert({
    user_id: userId,
    ...prefs,
    degree: prefs.degree || null,
    branch: prefs.branch || null,
    salary_period: "year",
  });
  if (error) throw new Error(`savePreferences: ${error.message}`);
}
