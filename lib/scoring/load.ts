import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { marketPulseSchema, pulseKey } from "@/lib/ai/tasks/market-pulse";
import { loadPreferences } from "@/lib/preferences/store";
import type { Database } from "@/lib/supabase/database.types";
import { isDraftEmpty } from "@/lib/vault/draft";
import { loadConfirmedVault } from "@/lib/vault/store";
import { rubricHash, scoreResume, type ParseabilityFlags, type Rubric } from "./resume-score";

/** Everything the score needs, read with the user's RLS-scoped client. */
export async function loadResumeScore(supabase: SupabaseClient<Database>, userId: string) {
  const [draft, prefsRes, upload, scoreRow] = await Promise.all([
    loadConfirmedVault(supabase, userId),
    loadPreferences(supabase, userId),
    supabase
      .from("uploads")
      .select("parseability")
      .eq("user_id", userId)
      .eq("parse_status", "done")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("resume_scores").select("vault_hash, rubric").eq("user_id", userId).maybeSingle(),
  ]);

  const { prefs, saved } = prefsRes;
  const role = prefs.target_titles[0];
  let demandSkills: string[] | null = null;
  if (saved && role) {
    const { data } = await supabase.from("market_pulse").select("summary").eq("key", pulseKey(role, prefs.countries[0])).maybeSingle();
    const pulse = marketPulseSchema.safeParse(data?.summary);
    if (pulse.success) demandSkills = pulse.data.top_skills.map((s) => s.skill);
  }

  const rubric = scoreRow.data && scoreRow.data.vault_hash === rubricHash(draft) ? (scoreRow.data.rubric as unknown as Rubric) : null;
  const score = scoreResume({
    draft,
    parseability: (upload.data?.parseability as ParseabilityFlags | null) ?? null,
    demandSkills,
    roleLabel: role,
    rubric,
  });
  return { score, draft, prefs, prefsSaved: saved, empty: isDraftEmpty(draft), role };
}
