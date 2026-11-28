import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

// Next.js 16 renamed middleware to proxy.
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Everything except static files, images, the Inngest endpoint and the extension API (bearer token, no cookies).
    "/((?!_next/static|_next/image|favicon.ico|api/inngest|api/extension|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
