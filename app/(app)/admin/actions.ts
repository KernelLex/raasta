"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { EVENTS, inngest } from "@/inngest/client";
import { requireAdmin } from "@/lib/auth/roles";
import { politeFetchJson } from "@/lib/jobs/pipeline";
import { ATS_ENDPOINTS, parseAts, type AtsType } from "@/lib/jobs/sources/ats";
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

const boardSchema = z.object({ ats_type: z.enum(["greenhouse", "lever", "ashby"]), token: z.string().trim().regex(/^[\w.-]{1,100}$/), company: z.string().trim().max(120) });

/** Test-crawl: fetch and parse the board without saving anything. */
export async function testBoard(input: z.input<typeof boardSchema>): Promise<{ ok: true; postings: number; sample: string[] } | { ok: false; error: string }> {
  await requireAdmin();
  const b = boardSchema.safeParse(input);
  if (!b.success) return { ok: false, error: "Check the ATS and board token." };
  try {
    const json = await politeFetchJson(ATS_ENDPOINTS[b.data.ats_type as AtsType](b.data.token));
    const postings = parseAts(b.data.ats_type as AtsType, json, b.data.token, b.data.company || b.data.token);
    return { ok: true, postings: postings.length, sample: postings.slice(0, 3).map((p) => p.title) };
  } catch {
    return { ok: false, error: "That board didn't answer. Check the token." };
  }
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
