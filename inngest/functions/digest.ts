import { sendDigestTo, resendSender } from "@/lib/digest/send";
import { createAdminClient } from "@/lib/supabase/admin";
import { EVENTS, inngest } from "../client";

/** Daily "new jobs for you" email at 08:00 IST, after the night's crawl and matching (BUILD.md Phase 12). */
export const sendDigests = inngest.createFunction(
  { id: "send-digests", triggers: [{ cron: "TZ=Asia/Kolkata 0 8 * * *" }, { event: EVENTS.digestRequested }], concurrency: { limit: 1 } },
  async ({ step }) => {
    const users = await step.run("who", async () => {
      const admin = createAdminClient();
      const { data: flag } = await admin.from("feature_flags").select("enabled").eq("key", "digest_emails").maybeSingle();
      if (flag && !flag.enabled) return [] as string[];
      const { data } = await admin.from("profiles").select("id").eq("email_digest", true).limit(5000);
      return (data ?? []).map((p) => p.id);
    });
    const tally: Record<string, number> = {};
    for (let i = 0; i < users.length; i += 50) {
      const batch = users.slice(i, i + 50);
      const out = await step.run(`send-${i}`, async () => {
        const admin = createAdminClient();
        const send = resendSender();
        const res: Record<string, number> = {};
        for (const id of batch) {
          const r = await sendDigestTo(admin, id, send);
          res[r] = (res[r] ?? 0) + 1;
        }
        return res;
      });
      for (const [k, v] of Object.entries(out)) tally[k] = (tally[k] ?? 0) + v;
    }
    return tally; // counts only
  },
);
