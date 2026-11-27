import "server-only";
import type { User } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * BUILD.md §15: admin only if the email is in ADMIN_EMAILS AND verified
 * (Google, or a confirmed email/password signup).
 */
export function shouldBeAdmin(email: string | undefined | null, emailVerified: boolean, adminEmails: string[]) {
  if (!email || !emailVerified) return false;
  return adminEmails.includes(email.trim().toLowerCase());
}

export function isEmailVerified(user: Pick<User, "email_confirmed_at">) {
  return Boolean(user.email_confirmed_at);
}

/** Sets profiles.role to match the rule above. Runs with the secret key (users can't write role). */
export async function syncAdminRole(user: User, adminEmails: string[] = env().ADMIN_EMAILS) {
  const desired = shouldBeAdmin(user.email, isEmailVerified(user), adminEmails) ? "admin" : "user";
  const admin = createAdminClient();
  const { error } = await admin.from("profiles").update({ role: desired }).eq("id", user.id).neq("role", desired);
  if (error) throw new Error(`syncAdminRole failed: ${error.message}`);
  return desired;
}
