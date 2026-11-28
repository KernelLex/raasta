import { NextResponse } from "next/server";
import { exportUserData } from "@/lib/account/data";
import { RATE_LIMITED, withinRateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/** Settings → "Export my data": a zip of everything we hold for the signed-in user (BUILD.md §16). */
export async function GET() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  if (!(await withinRateLimit(`export:${auth.user.id}`, 3))) return NextResponse.json({ error: RATE_LIMITED }, { status: 429 });
  const zip = await exportUserData(supabase, auth.user.id);
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(Buffer.from(zip), {
    headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="raasta-data-${day}.zip"`, "cache-control": "private, no-store" },
  });
}
