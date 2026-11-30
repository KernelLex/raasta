import "server-only";
import { defaultRunDeps } from "@/lib/ai";
import { runSkillNormalize } from "@/lib/ai/tasks/skill-normalize";
import { createAdminClient } from "@/lib/supabase/admin";
import { skillKey } from "./canonical";
import { fetchAll } from "@/lib/supabase/paging";

/**
 * Second pass for skills the alias list doesn't know (BUILD.md §9.3): Haiku maps them to an existing
 * canonical name or a standard new one, which is added to skills_canonical. Non-skills map to "".
 * Runs inside Inngest (secret key) only.
 */
export async function normalizeUnknownSkills(raw: string[], userId: string | null): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (raw.length === 0) return map;

  const admin = createAdminClient();
  const known = await fetchAll("skills_canonical", (from, to) => admin.from("skills_canonical").select("name").order("name").range(from, to));
  const knownByKey = new Map(known.map((k) => [skillKey(k.name), k.name]));

  const res = await runSkillNormalize(raw.slice(0, 80), [...knownByKey.values()], userId, defaultRunDeps());
  const toInsert: { name: string; category: string }[] = [];
  for (const s of res.output.skills) {
    if (!s.is_skill || !s.canonical.trim()) {
      map.set(skillKey(s.raw), "");
      continue;
    }
    const existing = knownByKey.get(skillKey(s.canonical));
    const name = existing ?? s.canonical.trim();
    if (!existing) {
      toInsert.push({ name, category: s.category.trim().toLowerCase() || "other" });
      knownByKey.set(skillKey(name), name);
    }
    map.set(skillKey(s.raw), name);
  }
  if (toInsert.length) {
    const { error: insertError } = await admin.from("skills_canonical").upsert(toInsert, { onConflict: "name", ignoreDuplicates: true });
    if (insertError) throw new Error(`skills_canonical insert: ${insertError.message}`);
  }
  return map;
}
