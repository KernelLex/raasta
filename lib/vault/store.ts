import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalSkill, extractMetrics, findSkillsInText, skillKey } from "@/lib/skills/canonical";
import type { Database, Json } from "@/lib/supabase/database.types";
import { confirmedOnly, emptyDraft, fromDbDate, toDbDate, vaultDraftSchema, type VaultDraft } from "./draft";
import { checkMissingInfo } from "./missing-info";

type Client = SupabaseClient<Database>;

const s = (v: string | null | undefined) => v ?? "";
const n = (v: string) => (v.trim() === "" ? null : v.trim());

/** Reads the signed-in user's vault (RLS-scoped client) into a VaultDraft. */
export async function loadVaultDraft(supabase: Client, userId: string): Promise<VaultDraft> {
  const [basics, exps, projs, bullets, edu, certs, achs, skills] = await Promise.all([
    supabase.from("vault_basics").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("experiences").select("*").eq("user_id", userId).order("sort"),
    supabase.from("projects").select("*").eq("user_id", userId).order("sort"),
    supabase.from("bullets").select("*").eq("user_id", userId).order("sort"),
    supabase.from("education").select("*").eq("user_id", userId).order("sort"),
    supabase.from("certifications").select("*").eq("user_id", userId).order("sort"),
    supabase.from("achievements").select("*").eq("user_id", userId).order("sort"),
    supabase.from("user_skills").select("id, raw_name, source, skills_canonical(name)").eq("user_id", userId),
  ]);
  for (const r of [basics, exps, projs, bullets, edu, certs, achs, skills]) {
    if (r.error) throw new Error(`loadVaultDraft: ${r.error.message}`);
  }

  const bulletsFor = (ownerType: "experience" | "project", ownerId: string) =>
    (bullets.data ?? [])
      .filter((b) => b.owner_type === ownerType && b.owner_id === ownerId)
      .map((b) => ({ id: b.id, text: b.text, source: b.source, verified: b.verified }));

  const draft = emptyDraft();
  const b = basics.data;
  if (b) {
    draft.basics = {
      full_name: s(b.full_name),
      email: s(b.email),
      phone: s(b.phone),
      location: s(b.location),
      headline: s(b.headline),
      summary: s(b.summary),
      links: Array.isArray(b.links) ? (b.links as { label: string; url: string }[]) : [],
    };
  }
  draft.experiences = (exps.data ?? []).map((e) => ({
    id: e.id,
    company: e.company,
    title: e.title,
    location: s(e.location),
    employment_type: s(e.employment_type),
    start: fromDbDate(e.start_date, e.start_precision),
    end: fromDbDate(e.end_date, e.end_precision),
    is_current: Boolean(e.is_current),
    description: s(e.description),
    source: e.source,
    verified: e.verified,
    bullets: bulletsFor("experience", e.id),
  }));
  draft.projects = (projs.data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    url: s(p.url),
    repo_url: s(p.repo_url),
    tech: p.tech ?? [],
    start: fromDbDate(p.start_date, p.start_precision),
    end: fromDbDate(p.end_date, p.end_precision),
    description: s(p.description),
    source: p.source,
    verified: p.verified,
    bullets: bulletsFor("project", p.id),
  }));
  draft.education = (edu.data ?? []).map((e) => ({
    id: e.id,
    institution: s(e.institution),
    degree: s(e.degree),
    field: s(e.field),
    start: fromDbDate(e.start_date, e.start_precision),
    end: fromDbDate(e.end_date, e.end_precision),
    grade: s(e.grade),
    details: s(e.details),
  }));
  draft.certifications = (certs.data ?? []).map((c) => ({
    id: c.id,
    name: s(c.name),
    issuer: s(c.issuer),
    date: fromDbDate(c.issued_on, c.issued_precision),
    url: s(c.url),
  }));
  draft.achievements = (achs.data ?? []).map((a) => ({
    id: a.id,
    text: s(a.text),
    date: fromDbDate(a.date, a.date_precision),
    url: s(a.url),
  }));
  draft.skills = (skills.data ?? []).map((k) => ({
    id: k.id,
    name: (k.skills_canonical as { name: string } | null)?.name ?? k.raw_name,
    source: k.source,
  }));
  return draft;
}

/**
 * Turns a draft into the save_vault() payload: ids for new items, dates with precision,
 * deterministic bullet metrics/skills, canonical skill ids, and the recomputed missing-info list.
 */
export async function buildSavePayload(supabase: Client, input: unknown, newId: () => string = () => crypto.randomUUID()) {
  const draft = vaultDraftSchema.parse(input);

  // Give every item an id now, so bullets can point at their parent and the missing-info paths are final.
  for (const list of [draft.experiences, draft.projects, draft.education, draft.certifications, draft.achievements, draft.skills]) {
    for (const item of list) item.id ??= newId();
  }
  for (const owner of [...draft.experiences, ...draft.projects]) for (const b of owner.bullets) b.id ??= newId();

  // Canonical skill ids (alias list first, then the DB table, which can hold more than the JSON).
  const names = [...new Set(draft.skills.map((k) => canonicalSkill(k.name) ?? k.name.trim()))];
  const { data: canon, error } = await supabase.from("skills_canonical").select("id, name").in("name", names);
  if (error) throw new Error(`skills lookup: ${error.message}`);
  const idByKey = new Map((canon ?? []).map((c) => [skillKey(c.name), c.id]));

  const seenSkill = new Set<string>();
  const userSkills = draft.skills.flatMap((k) => {
    const name = canonicalSkill(k.name) ?? k.name.trim();
    const key = skillKey(name);
    if (seenSkill.has(key)) return [];
    seenSkill.add(key);
    return [{ id: k.id, skill_id: idByKey.get(key) ?? null, raw_name: name, source: k.source, verified: true }];
  });

  const bulletRows = (ownerType: "experience" | "project", ownerId: string, bullets: VaultDraft["experiences"][number]["bullets"]) =>
    bullets.map((b, i) => ({
      id: b.id,
      owner_type: ownerType,
      owner_id: ownerId,
      text: b.text,
      metrics: extractMetrics(b.text),
      skills: findSkillsInText(b.text),
      source: b.source,
      verified: b.verified,
      sort: i,
    }));

  const report = checkMissingInfo(draft);

  const payload = {
    basics: {
      full_name: n(draft.basics.full_name),
      email: n(draft.basics.email),
      phone: n(draft.basics.phone),
      location: n(draft.basics.location),
      headline: n(draft.basics.headline),
      summary: n(draft.basics.summary),
      links: draft.basics.links,
    },
    experiences: draft.experiences.map((e, i) => {
      const start = toDbDate(e.start);
      const end = toDbDate(e.is_current ? "" : e.end);
      return {
        id: e.id,
        company: e.company,
        title: e.title,
        location: n(e.location),
        employment_type: n(e.employment_type),
        start_date: start.date,
        start_precision: start.precision,
        end_date: end.date,
        end_precision: end.precision,
        is_current: e.is_current,
        description: n(e.description),
        source: e.source,
        verified: e.verified,
        sort: i,
      };
    }),
    projects: draft.projects.map((p, i) => {
      const start = toDbDate(p.start);
      const end = toDbDate(p.end);
      return {
        id: p.id,
        name: p.name,
        url: n(p.url),
        repo_url: n(p.repo_url),
        tech: p.tech,
        start_date: start.date,
        start_precision: start.precision,
        end_date: end.date,
        end_precision: end.precision,
        description: n(p.description),
        source: p.source,
        verified: p.verified,
        sort: i,
      };
    }),
    bullets: [
      ...draft.experiences.flatMap((e) => bulletRows("experience", e.id!, e.bullets)),
      ...draft.projects.flatMap((p) => bulletRows("project", p.id!, p.bullets)),
    ],
    education: draft.education.map((e, i) => {
      const start = toDbDate(e.start);
      const end = toDbDate(e.end);
      return {
        id: e.id,
        institution: e.institution,
        degree: n(e.degree),
        field: n(e.field),
        start_date: start.date,
        start_precision: start.precision,
        end_date: end.date,
        end_precision: end.precision,
        grade: n(e.grade),
        details: n(e.details),
        sort: i,
      };
    }),
    certifications: draft.certifications.map((c, i) => {
      const d = toDbDate(c.date);
      return { id: c.id, name: c.name, issuer: n(c.issuer), issued_on: d.date, issued_precision: d.precision, url: n(c.url), sort: i };
    }),
    achievements: draft.achievements.map((a, i) => {
      const d = toDbDate(a.date);
      return { id: a.id, text: a.text, date: d.date, date_precision: d.precision, url: n(a.url), sort: i };
    }),
    user_skills: userSkills,
    missing_info: report.items.map((m) => ({ path: m.path, code: m.code, message: m.message, severity: m.severity })),
  };

  return { draft, payload, report };
}

/** The vault without unconfirmed drafts: what every AI feature uses (see confirmedOnly). */
export async function loadConfirmedVault(supabase: Client, userId: string): Promise<VaultDraft> {
  return confirmedOnly(await loadVaultDraft(supabase, userId));
}

/** Validates, prepares and saves the whole vault in one transaction (save_vault RPC, runs as the user). */
export async function saveVaultDraft(supabase: Client, input: unknown) {
  const { draft, payload, report } = await buildSavePayload(supabase, input);
  const { error } = await supabase.rpc("save_vault", { p: payload as unknown as Json });
  if (error) throw new Error(`save_vault: ${error.message}`);
  return { draft, report };
}
