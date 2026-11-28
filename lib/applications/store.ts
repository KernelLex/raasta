import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import type { VaultDraft } from "@/lib/vault/draft";
import { applicationDefaultsSchema, STANDARD_QUESTIONS, type ApplicationDefaults } from "./questions";

type Client = SupabaseClient<Database>;

export async function loadDefaults(supabase: Client, userId: string): Promise<ApplicationDefaults> {
  const { data } = await supabase.from("vault_basics").select("application_defaults").eq("user_id", userId).maybeSingle();
  const parsed = applicationDefaultsSchema.safeParse(data?.application_defaults ?? {});
  return parsed.success ? parsed.data : applicationDefaultsSchema.parse({});
}

export async function saveDefaults(supabase: Client, userId: string, input: unknown) {
  const defaults = applicationDefaultsSchema.parse(input);
  const { data: existing } = await supabase.from("vault_basics").select("user_id").eq("user_id", userId).maybeSingle();
  const { error } = existing
    ? await supabase.from("vault_basics").update({ application_defaults: defaults as unknown as Json }).eq("user_id", userId)
    : await supabase.from("vault_basics").insert({ user_id: userId, application_defaults: defaults as unknown as Json });
  if (error) throw new Error(`saveDefaults: ${error.message}`);
  return defaults;
}

export type StandardAnswer = { key: string; question: string; answer: string | null; hint: string };

/** Personal/legal answers come ONLY from what the user typed (BUILD.md §12.1). No AI here. */
export function standardAnswers(defaults: ApplicationDefaults, vault: VaultDraft): StandardAnswer[] {
  const rows: StandardAnswer[] = STANDARD_QUESTIONS.map((q) => ({ key: q.key, question: q.question, answer: defaults[q.key] || null, hint: q.hint }));
  const links = vault.basics.links.map((l) => l.url).join("\n");
  rows.push({ key: "links", question: "LinkedIn / GitHub / portfolio", answer: links || null, hint: "Add links in your vault" });
  rows.push({ key: "location", question: "Where are you based?", answer: vault.basics.location || null, hint: "Add your city in your vault" });
  return rows;
}

export type AppStatus = Database["public"]["Enums"]["app_status"];

/** Creates or updates the user's application for a job, linked to the exact resume version sent (§12.1). */
export async function logApplication(supabase: Client, userId: string, input: { jobId: string; versionId: string | null; status: AppStatus; via: "web" | "extension" | "manual" }) {
  const { data: existing } = await supabase.from("applications").select("id, applied_at, resume_version_id").eq("user_id", userId).eq("job_id", input.jobId).maybeSingle();
  const appliedAt = input.status === "applied" ? (existing?.applied_at ?? new Date().toISOString()) : existing?.applied_at ?? null;
  const row = { status: input.status, via: input.via, resume_version_id: input.versionId ?? existing?.resume_version_id ?? null, applied_at: appliedAt };
  const res = existing
    ? await supabase.from("applications").update(row).eq("id", existing.id).select("id").single()
    : await supabase.from("applications").insert({ user_id: userId, job_id: input.jobId, ...row }).select("id").single();
  if (res.error || !res.data) throw new Error(`logApplication: ${res.error?.message}`);
  return res.data.id;
}
