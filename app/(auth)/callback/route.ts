import { NextResponse, type NextRequest } from "next/server";
import { syncAdminRole } from "@/lib/auth/admin-sync";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/utils";

/**
 * Lands here after Google sign-in and after clicking the email-confirmation link.
 * Exchanges the code (or verifies the email token hash) for a session, then applies the admin rule (BUILD.md §15).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const next = safeNextPath(searchParams.get("next"));
  const supabase = await createClient();

  // Email links use token_hash (works even if opened in another browser or on a phone); Google uses a PKCE code.
  let result;
  if (tokenHash && (type === "signup" || type === "email" || type === "magiclink" || type === "recovery" || type === "email_change")) {
    result = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  } else if (code) {
    result = await supabase.auth.exchangeCodeForSession(code);
  } else {
    return NextResponse.redirect(new URL("/login?error=link", origin));
  }
  const { data, error } = result;
  if (error || !data.user) {
    return NextResponse.redirect(new URL("/login?error=link", origin));
  }

  await syncAdminRole(data.user);
  return NextResponse.redirect(new URL(next, origin));
}
