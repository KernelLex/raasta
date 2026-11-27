"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { syncAdminRole } from "@/lib/auth/admin-sync";
import { env } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/utils";

export type AuthFormState =
  | {
      error?: string;
      fields?: Partial<Record<"email" | "password" | "fullName", string>>;
      /** What the person typed (never the password), so a failed submit doesn't wipe the form. */
      values?: { email?: string; fullName?: string };
    }
  | undefined;

const typed = (form: FormData) => ({
  email: String(form.get("email") ?? ""),
  fullName: String(form.get("fullName") ?? ""),
});

const signInSchema = z.object({
  email: z.email("Enter a valid email."),
  password: z.string().min(1, "Enter your password."),
});

const signUpSchema = z.object({
  fullName: z.string().trim().min(1, "Tell us your name.").max(120),
  email: z.email("Enter a valid email."),
  password: z.string().min(8, "Use at least 8 characters."),
});

function fieldErrors(error: z.ZodError) {
  const out: Record<string, string> = {};
  for (const issue of error.issues) out[String(issue.path[0])] ??= issue.message;
  return out;
}

export async function signInAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const parsed = signInSchema.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: typed(form) };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error || !data.user) {
    return {
      values: typed(form),
      error: error?.code === "email_not_confirmed"
        ? "Please confirm your email first. Check your inbox for the link."
        : "That email and password don't match.",
    };
  }
  await syncAdminRole(data.user);
  redirect(safeNextPath(String(form.get("next") ?? "")));
}

export async function signUpAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const parsed = signUpSchema.safeParse({
    fullName: form.get("fullName"),
    email: form.get("email"),
    password: form.get("password"),
  });
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: typed(form) };

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: `${env().APP_URL}/callback`,
      data: { full_name: parsed.data.fullName },
    },
  });
  if (error) {
    return { values: typed(form), error: error.code === "weak_password" ? "Pick a stronger password." : "We couldn't create your account. Please try again." };
  }
  redirect("/check-email");
}

export async function googleSignInAction(form: FormData): Promise<void> {
  const supabase = await createClient();
  const next = safeNextPath(String(form.get("next") ?? ""));
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${env().APP_URL}/callback?next=${encodeURIComponent(next)}` },
  });
  if (error || !data.url) redirect("/login?error=google");
  redirect(data.url);
}

export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
