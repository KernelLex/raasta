"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { EVENTS, inngest } from "@/inngest/client";
import { requireAdmin } from "@/lib/auth/roles";
import { TIER_RANGE } from "@/lib/harvester/schedule";
import { politeFetchJson } from "@/lib/jobs/pipeline";
import { ATS_TYPES, fetchBoard, type AtsType } from "@/lib/jobs/sources/ats";
import { createAdminClient } from "@/lib/supabase/admin";

/** Admin dashboard actions (BUILD.md §15). Every one checks the admin role first; the secret key is used after. */

const RUNS = { crawl: EVENTS.jobsCrawlRequested, extract: EVENTS.jobsExtractRequested, demand: EVENTS.skillDemandRequested, digest: EVENTS.digestRequested } as const;

export async function runNow(job: keyof typeof RUNS) {
  await requireAdmin();
  await inngest.send({ name: RUNS[z.enum(["crawl", "extract", "demand", "digest"]).parse(job)], data: {} });
  return { ok: true as const };
}

export async function setFlag(key: string, enabled: boolean) {
  await requireAdmin();
  await createAdminClient().from("feature_flags").update({ enabled: z.boolean().parse(enabled), updated_at: new Date().toISOString() }).eq("key", z.string().max(60).parse(key));
  revalidatePath("/admin");
}

export async function setBoardActive(id: number, active: boolean) {
  await requireAdmin();
  await createAdminClient().from("ats_boards").update({ active: z.boolean().parse(active) }).eq("id", z.number().int().parse(id));
  revalidatePath("/admin");
}

const boardSchema = z.object({ ats_type: z.enum(ATS_TYPES as [AtsType, ...AtsType[]]), token: z.string().trim().regex(/^[\w.-]{1,100}$/), company: z.string().trim().max(120) });

/** Test-crawl: fetch and parse the board without saving anything. */
export async function testBoard(input: z.input<typeof boardSchema>): Promise<{ ok: true; postings: number; sample: string[] } | { ok: false; error: string }> {
  await requireAdmin();
  const b = boardSchema.safeParse(input);
  if (!b.success) return { ok: false, error: "Check the ATS and board token." };
  try {
    const postings = await fetchBoard(b.data.ats_type, b.data.token, b.data.company || b.data.token, (url) => politeFetchJson(url));
    return { ok: true, postings: postings.length, sample: postings.slice(0, 3).map((p) => p.title) };
  } catch {
    return { ok: false, error: "That board didn't answer. Check the token." };
  }
}

// ── Harvester (BUILD.md §9A.10) ─────────────────────────
export async function runHarvest() {
  await requireAdmin();
  await inngest.send([{ name: EVENTS.harvestTickRequested, data: {} }, { name: EVENTS.harvestPostsCaptured, data: {} }]);
  return { ok: true as const };
}

const sourceStatus = z.enum(["active", "candidate", "paused", "blocked"]);

/** Promote a candidate, pause a noisy source, or bring one back. Polling picks it up on the next tick. */
export async function setSourceStatus(id: string, status: z.input<typeof sourceStatus>) {
  await requireAdmin();
  const s = sourceStatus.parse(status);
  await createAdminClient()
    .from("sources")
    .update({ status: s, ...(s === "active" ? { next_poll_at: new Date().toISOString(), consecutive_failures: 0 } : {}) })
    .eq("id", z.uuid().parse(id));
  revalidatePath("/admin");
}

const sourceInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("telegram_public"), handle: z.string().trim().transform((h) => h.replace(/^@|^https?:\/\/(t|telegram)\.me\/(s\/)?/i, "").split(/[/?]/)[0].toLowerCase()).pipe(z.string().regex(/^[a-z][a-z0-9_]{4,31}$/)) }),
  z.object({ kind: z.literal("blog_feed"), handle: z.url({ protocol: /^https$/ }) }),
  z.object({ kind: z.literal("career_page"), handle: z.url({ protocol: /^https$/ }) }),
]);

export async function addSource(input: { kind: string; handle: string; tier?: string }): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin();
  const parsed = sourceInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Use a public channel name (like freshersdunia) or an https:// feed or careers page." };
  const tier = z.enum(["A", "B", "C"]).catch("B").parse(input.tier);
  const { error } = await createAdminClient()
    .from("sources")
    .insert({ kind: parsed.data.kind, handle: parsed.data.handle, status: "active", tier, discovered_from: "admin", country_hint: "IN", poll_interval_min: TIER_RANGE[tier].min });
  if (error) return { ok: false, error: error.code === "23505" ? "That source is already on the list." : "Couldn't add it." };
  revalidatePath("/admin");
  return { ok: true };
}

export async function addBoard(input: z.input<typeof boardSchema>): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin();
  const b = boardSchema.safeParse(input);
  if (!b.success) return { ok: false, error: "Check the ATS and board token." };
  const { error } = await createAdminClient().from("ats_boards").insert({ ats_type: b.data.ats_type, token: b.data.token, company: b.data.company || null, active: true, discovered_from: "admin" });
  if (error) return { ok: false, error: error.code === "23505" ? "That board is already on the list." : "Couldn't add it." };
  revalidatePath("/admin");
  return { ok: true };
}
