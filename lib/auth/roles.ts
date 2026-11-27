import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type CurrentUser = {
  id: string;
  email: string;
  fullName: string | null;
  role: "user" | "admin";
  onboardingStep: string;
};

/** The signed-in user + profile, or null. Cached per request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, role, onboarding_step")
    .eq("id", auth.user.id)
    .single();

  return {
    id: auth.user.id,
    email: auth.user.email ?? "",
    fullName: profile?.full_name ?? null,
    role: profile?.role ?? "user",
    onboardingStep: profile?.onboarding_step ?? "upload",
  };
});

export function isAdmin(user: Pick<CurrentUser, "role"> | null): boolean {
  return user?.role === "admin";
}

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** Non-admins get a 404, so admin pages don't advertise themselves. */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!isAdmin(user)) notFound();
  return user;
}
