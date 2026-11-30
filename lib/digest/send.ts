import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { greetingName } from "@/lib/format/name";
import type { Database } from "@/lib/supabase/database.types";
import { renderDigest, unsubscribeToken, type DigestJob } from "./email";

/**
 * Daily digest (BUILD.md Phase 12): for each opted-in user, up to 5 new matches (score ≥ 60, found since the last
 * email, not hidden) → one email via Resend. Nothing is sent without RESEND_API_KEY or when the admin flag is off.
 */
type Db = SupabaseClient<Database>;
export const DIGEST = { minScore: 60, max: 5 } as const;

export const unsubscribeSecret = () => `${env().SUPABASE_SECRET_KEY}:unsubscribe`;

export async function digestJobs(admin: Db, userId: string, since: string): Promise<DigestJob[]> {
  const { data } = await admin
    .from("job_matches")
    .select("score, state, computed_at, jobs!inner(id, title, company, city, country, remote, is_active, first_seen_at)")
    .eq("user_id", userId)
    .gte("score", DIGEST.minScore)
    .neq("state", "hidden")
    .eq("jobs.is_active", true)
    .gt("jobs.first_seen_at", since)
    .order("score", { ascending: false })
    .limit(DIGEST.max);
  return (data ?? []).map((m) => {
    const j = m.jobs as unknown as { id: string; title: string; company: string; city: string | null; country: string | null; remote: string | null };
    return { id: j.id, title: j.title, company: j.company, place: j.remote === "remote" ? "Remote" : (j.city ?? j.country ?? ""), score: Math.round(Number(m.score)) };
  });
}

export type SendEmail = (msg: { to: string; subject: string; html: string; text: string; headers: Record<string, string> }) => Promise<boolean>;

export const resendSender = (): SendEmail | null => {
  const e = env();
  if (!e.RESEND_API_KEY) return null;
  return async (msg) => {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${e.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: e.EMAIL_FROM, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, headers: msg.headers }),
      signal: AbortSignal.timeout(15_000),
    });
    return res.ok;
  };
};

/** Sends today's digest to one user. Returns what happened (no addresses or job data, for logs). */
export async function sendDigestTo(admin: Db, userId: string, send: SendEmail | null, now = new Date()): Promise<"sent" | "nothing_new" | "no_sender" | "failed" | "skipped"> {
  const { data: p } = await admin.from("profiles").select("email, full_name, email_digest, last_digest_at").eq("id", userId).maybeSingle();
  if (!p?.email || !p.email_digest) return "skipped";
  const since = p.last_digest_at ?? new Date(now.getTime() - 86_400_000).toISOString();
  const jobs = await digestJobs(admin, userId, since);
  if (!jobs.length) return "nothing_new";
  if (!send) return "no_sender";
  const appUrl = env().APP_URL.replace(/\/$/, "");
  const unsubscribeUrl = `${appUrl}/unsubscribe?u=${userId}&t=${unsubscribeToken(userId, unsubscribeSecret())}`;
  const mail = renderDigest({ firstName: greetingName(p.full_name), jobs, appUrl, unsubscribeUrl });
  const ok = await send({ to: p.email, ...mail, headers: { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
  if (!ok) return "failed";
  await admin.from("profiles").update({ last_digest_at: now.toISOString() }).eq("id", userId);
  return "sent";
}
