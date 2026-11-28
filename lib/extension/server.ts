import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RunDeps } from "@/lib/ai/run";
import { loadDefaults } from "@/lib/applications/store";
import { addExternalJob, ExternalJobError } from "@/lib/jobs/external";
import { classifyJobUrl } from "@/lib/jobs/external-url";
import { coverLetterDocSchema, coverLetterText, letterReady } from "@/lib/letters/core";
import { provenanceSchema, unverifiedKeys } from "@/lib/resume/schema";
import type { Database } from "@/lib/supabase/database.types";
import type { VaultDraft } from "@/lib/vault/draft";
import { loadConfirmedVault } from "@/lib/vault/store";
import type { MatchJobOutput, Profile, VersionSummary } from "./contract";

/**
 * Server logic behind /api/extension/* (BUILD.md §12.3). `db` is the secret-key client, so every query here
 * filters by the verified userId (D-016).
 */
type Db = SupabaseClient<Database>;

const linkOf = (vault: VaultDraft, re: RegExp) => vault.basics.links.find((l) => re.test(l.url) || re.test(l.label))?.url ?? "";

export function profileFrom(vault: VaultDraft, defaults: Profile["defaults"]): Profile {
  const name = vault.basics.full_name.trim();
  const [firstName = "", ...rest] = name.split(/\s+/);
  const current = vault.experiences.find((e) => e.is_current) ?? vault.experiences[0];
  const portfolio = vault.basics.links.find((l) => !/linkedin\.com|github\.com/i.test(l.url))?.url ?? "";
  return {
    firstName,
    lastName: rest.join(" "),
    fullName: name,
    email: vault.basics.email,
    phone: vault.basics.phone,
    location: vault.basics.location,
    linkedin: linkOf(vault, /linkedin\.com/i),
    github: linkOf(vault, /github\.com/i),
    portfolio,
    currentCompany: current?.is_current ? current.company : "",
    currentTitle: current?.is_current ? current.title : "",
    defaults,
  };
}

export async function loadProfile(db: Db, userId: string) {
  const [vault, defaults] = await Promise.all([loadConfirmedVault(db, userId), loadDefaults(db, userId)]);
  return { vault, profile: profileFrom(vault, defaults) };
}

/** A job this user can see: crawled (added_by null) or one they added. */
export async function visibleJob(db: Db, userId: string, jobId: string) {
  const { data } = await db.from("jobs").select("id, title, company, description, req").eq("id", jobId).or(`added_by.is.null,added_by.eq.${userId}`).maybeSingle();
  return data;
}

/** Finds the job behind an application page: by ATS ids first, then by its link. No AI. */
export async function findJobForUrl(db: Db, userId: string, url: string): Promise<{ id: string; title: string; company: string } | null> {
  const kind = classifyJobUrl(url);
  const visible = `added_by.is.null,added_by.eq.${userId}`;
  if (kind.kind === "ats") {
    const { data } = await db
      .from("jobs")
      .select("id, title, company, added_by")
      .eq("ats_type", kind.ats)
      .ilike("ats_board_token", kind.token)
      .or(`source_job_id.eq.${kind.jobId},apply_url.ilike.%${kind.jobId}%`) // ids are digits/uuids (classifyJobUrl)
      .order("is_active", { ascending: false })
      .limit(10);
    const mine = (data ?? []).filter((j) => j.added_by === null || j.added_by === userId);
    const hit = mine.find((j) => j.added_by === userId) ?? mine[0];
    if (hit) return { id: hit.id, title: hit.title, company: hit.company };
  }
  const bare = url.split(/[?#]/)[0];
  const { data } = await db.from("jobs").select("id, title, company").in("apply_url", [url, bare]).or(visible).limit(1).maybeSingle();
  return data;
}

export async function versionSummaries(db: Db, userId: string, jobId: string): Promise<VersionSummary[]> {
  const { data } = await db
    .from("resume_versions")
    .select("id, title, status, ats_score, provenance, created_at")
    .eq("user_id", userId)
    .eq("job_id", jobId)
    .order("created_at", { ascending: false })
    .limit(5);
  return (data ?? []).map((v) => {
    const prov = provenanceSchema.safeParse(v.provenance);
    return {
      id: v.id,
      title: v.title ?? "Tailored resume",
      status: v.status,
      atsScore: v.ats_score === null ? null : Number(v.ats_score),
      unverified: prov.success ? unverifiedKeys(prov.data).length : 0,
      createdAt: v.created_at ?? "",
    };
  });
}

/**
 * Application page → job (BUILD.md §12.3 step 1): an existing job when we know it, otherwise a new private job
 * from the ATS API (no AI) or from the page text the extension read (one small Haiku call).
 */
export async function matchJob(db: Db, userId: string, input: { url: string; text: string }, run: RunDeps): Promise<MatchJobOutput> {
  const kind = classifyJobUrl(input.url);
  if (kind.kind === "banned" || kind.kind === "invalid") throw new ExternalJobError("Raasta doesn't work on this site.");

  let job = await findJobForUrl(db, userId, input.url);
  if (!job) {
    let id: string;
    try {
      id = await addExternalJob(db, kind.kind === "ats" ? { userId, url: input.url } : { userId, text: input.text, pageUrl: input.url }, { run });
    } catch (err) {
      // ATS API unavailable for this board: fall back to the page text the extension read.
      if (!(err instanceof ExternalJobError) || kind.kind !== "ats" || input.text.trim().length < 100) throw err;
      id = await addExternalJob(db, { userId, text: input.text, pageUrl: input.url }, { run });
    }
    const { data } = await db.from("jobs").select("id, title, company").eq("id", id).eq("added_by", userId).single();
    job = data!;
  }

  const [versions, app, { profile }, letter] = await Promise.all([
    versionSummaries(db, userId, job.id),
    db.from("applications").select("status, resume_version_id").eq("user_id", userId).eq("job_id", job.id).maybeSingle(),
    loadProfile(db, userId),
    db.from("generated_docs").select("id, content").eq("user_id", userId).eq("job_id", job.id).eq("type", "cover_letter").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const cl = coverLetterDocSchema.safeParse(letter.data?.content);
  return {
    job,
    versions,
    application: app.data ? { status: app.data.status, versionId: app.data.resume_version_id } : null,
    profile,
    coverLetter: letter.data && cl.success ? { id: letter.data.id, ready: letterReady(cl.data), text: coverLetterText(cl.data) } : null,
  };
}
