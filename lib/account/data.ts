import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { strToU8, zipSync } from "fflate";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { loadVaultDraft } from "@/lib/vault/store";

/**
 * Settings → "Export my data" and "Delete my account" (BUILD.md §16).
 * Export reads everything through the user's own RLS client; deletion purges storage, then deletes the auth user
 * (every user table cascades from profiles). AI usage rows keep only counts and cost, with user_id set to null.
 */
type Db = SupabaseClient<Database>;
export const BUCKETS = ["uploads", "resumes"] as const;

const USER_TABLES = ["preferences", "resume_versions", "applications", "generated_docs", "job_matches", "uploads", "github_imports", "missing_info", "resume_scores"] as const;

export async function exportUserData(db: Db, userId: string): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const json = (name: string, data: unknown) => (files[name] = strToU8(JSON.stringify(data, null, 2)));

  const { data: profile } = await db.from("profiles").select("full_name, email, created_at, onboarding_step, email_digest").eq("id", userId).maybeSingle();
  const { data: tokens } = await db.from("extension_tokens").select("label, created_at, last_used_at, revoked_at").eq("user_id", userId);
  const tables: Record<string, unknown> = {};
  for (const t of USER_TABLES) {
    const { data } = await db.from(t).select("*").eq("user_id", userId);
    tables[t] = (data ?? []).map((row) => {
      const r = { ...(row as Record<string, unknown>) };
      delete r.embedding; // vectors aren't useful to people and are large
      return r;
    });
  }
  json("raasta-export.json", {
    exported_at: new Date().toISOString(),
    profile,
    vault: await loadVaultDraft(db, userId),
    ...tables,
    extension_tokens: tokens ?? [],
    note: "Your Raasta data. Files you uploaded and resumes we generated are in the uploads/ and resumes/ folders.",
  });

  for (const bucket of BUCKETS) {
    const { data: list } = await db.storage.from(bucket).list(userId, { limit: 1000 });
    for (const f of list ?? []) {
      if (!f.id) continue; // folders
      const { data: blob } = await db.storage.from(bucket).download(`${userId}/${f.name}`);
      if (blob) files[`${bucket}/${f.name}`] = new Uint8Array(await blob.arrayBuffer());
    }
  }
  return zipSync(files, { level: 6 });
}

/** Removes the user's files, then the account (cascade). Uses the secret key: users can't delete auth users. */
export async function deleteAccount(userId: string): Promise<void> {
  const admin = createAdminClient();
  for (const bucket of BUCKETS) {
    for (;;) {
      const { data: list } = await admin.storage.from(bucket).list(userId, { limit: 1000 });
      const paths = (list ?? []).filter((f) => f.id).map((f) => `${userId}/${f.name}`);
      if (!paths.length) break;
      const { error } = await admin.storage.from(bucket).remove(paths);
      if (error) throw new Error(`storage purge ${bucket}: ${error.message}`);
    }
  }
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) throw new Error(`delete user: ${error.message}`);
}
