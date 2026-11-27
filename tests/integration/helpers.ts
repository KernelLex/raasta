import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const secret = process.env.SUPABASE_SECRET_KEY!;

export const admin = createClient<Database>(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

export type TestUser = { id: string; email: string; client: SupabaseClient<Database> };

const created: string[] = [];

/** Synthetic test user (example.com, never emailed). `confirmed` controls email verification. */
export async function createTestUser(label: string, opts: { confirmed?: boolean; signIn?: boolean } = {}): Promise<TestUser> {
  const email = `raasta-test-${label}-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: opts.confirmed ?? true,
    user_metadata: { full_name: `Test ${label}` },
  });
  if (error || !data.user) throw new Error(`createUser failed: ${error?.message}`);
  created.push(data.user.id);

  const client = createClient<Database>(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
  if (opts.signIn ?? true) {
    const { error: signInError } = await client.auth.signInWithPassword({ email, password });
    if (signInError) throw new Error(`signIn failed: ${signInError.message}`);
  }
  return { id: data.user.id, email, client };
}

export async function deleteTestUsers() {
  for (const id of created.splice(0)) {
    await admin.from("ai_usage").delete().eq("user_id", id);
    await admin.storage.from("uploads").remove([`${id}/hello.txt`]);
    await admin.auth.admin.deleteUser(id);
  }
}
