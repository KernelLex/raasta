import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { verifyUnsubscribe } from "@/lib/digest/email";
import { unsubscribeSecret } from "@/lib/digest/send";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false } };

/** One-click unsubscribe from the daily email (signed link; works without signing in). */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ u?: string; t?: string }> }) {
  const { u, t } = await searchParams;
  const valid = z.uuid().safeParse(u).success && typeof t === "string" && verifyUnsubscribe(u!, t, unsubscribeSecret());
  if (valid) await createAdminClient().from("profiles").update({ email_digest: false }).eq("id", u!);
  return (
    <div className="mx-auto flex max-w-md flex-col gap-3 px-5 py-24 text-center">
      <h1 className="font-serif text-title font-medium">{valid ? "You're unsubscribed" : "That link doesn't work"}</h1>
      <p className="text-body text-muted-foreground">{valid ? "We won't send you job emails any more. You can turn them back on in Settings." : "It may be incomplete. You can turn job emails off in Settings."}</p>
      <Link href="/settings#notifications" className="text-body text-primary hover:underline">Open Settings</Link>
    </div>
  );
}
