import { NextResponse, type NextRequest } from "next/server";
import { syncAdminRole } from "@/lib/auth/admin-sync";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/utils";

/**
 * Lands here after Google sign-in and after clicking the email-confirmation link.
 * Exchanges the code for a session, then applies the admin rule (BUILD.md §15).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  if (!code) {
    return NextResponse.redirect(new URL("/login?error=link", origin));
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    return NextResponse.redirect(new URL("/login?error=link", origin));
  }

  await syncAdminRole(data.user);
  return NextResponse.redirect(new URL(next, origin));
}
