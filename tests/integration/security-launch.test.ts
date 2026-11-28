import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteAccount, exportUserData } from "@/lib/account/data";
import { unsubscribeToken, verifyUnsubscribe } from "@/lib/digest/email";
import { sendDigestTo, unsubscribeSecret, type SendEmail } from "@/lib/digest/send";
import { recordError } from "@/lib/monitoring/errors";
import { admin, createTestUser, deleteTestUsers, type TestUser } from "./helpers";

/**
 * Phase 12 security suite (BUILD.md §16): every user table is private both ways, shared caches and ops tables
 * are read-only or invisible to users, and export/delete/digest only ever touch the right person.
 */
let a: TestUser;
let b: TestUser;
let jobId = "";

beforeAll(async () => {
  a = await createTestUser("sec-a");
  b = await createTestUser("sec-b");
  const { data: job } = await admin.from("jobs").select("id").eq("is_active", true).is("added_by", null).limit(1).single();
  jobId = job!.id;
  // Some data for A in every user table that matters.
  await admin.from("vault_basics").upsert({ user_id: a.id, full_name: "Sec A", email: "sec.a@example.com" });
  await admin.from("projects").insert({ user_id: a.id, name: "Secret project", source: "manual", sort: 0 });
  await admin.from("preferences").upsert({ user_id: a.id, target_titles: ["Data Analyst"], countries: ["IN"] });
  await admin.from("applications").insert({ user_id: a.id, job_id: jobId, status: "applied" });
  await admin.from("generated_docs").insert({ user_id: a.id, job_id: jobId, type: "cover_letter", content: { secret: true } });
  await admin.from("resume_versions").insert({ user_id: a.id, job_id: jobId, kind: "tailored", doc: {}, provenance: {}, status: "ready" });
  await admin.from("github_imports").insert({ user_id: a.id, username: "sec-a", repos: [] });
  await admin.from("extension_tokens").insert({ user_id: a.id, token_hash: `sec-${a.id}`, label: "test" });
  const up = await admin.storage.from("uploads").upload(`${a.id}/resume.pdf`, new Blob(["%PDF-1.4 synthetic resume"], { type: "application/pdf" }), { upsert: true, contentType: "application/pdf" });
  if (up.error) throw up.error;
});
afterAll(deleteTestUsers);

const USER_TABLES = ["vault_basics", "projects", "preferences", "applications", "generated_docs", "resume_versions", "github_imports", "extension_tokens"] as const;

describe("every user table is private", () => {
  it.each(USER_TABLES)("%s: B can't read, change or delete A's rows", async (t) => {
    expect((await b.client.from(t).select("user_id").eq("user_id", a.id)).data).toEqual([]);
    const upd = await b.client.from(t).update({ user_id: b.id } as never).eq("user_id", a.id).select("user_id");
    expect(upd.data ?? []).toEqual([]);
    const del = await b.client.from(t).delete().eq("user_id", a.id).select("user_id");
    expect(del.data ?? []).toEqual([]);
    expect((await admin.from(t).select("user_id").eq("user_id", a.id)).data!.length).toBeGreaterThan(0);
  });
});

describe("shared caches and ops tables", () => {
  it("caches are read-only for users", async () => {
    for (const t of ["skill_demand", "salary_cache", "company_intel", "market_pulse"] as const) {
      const ins = await a.client.from(t).insert({} as never);
      expect(ins.error, t).toBeTruthy();
    }
  });

  it("ops tables are invisible to users", async () => {
    for (const t of ["app_errors", "feature_flags", "rate_limits", "ai_usage", "ingestion_runs"] as const) {
      const r = await a.client.from(t).select("*").limit(1);
      expect(Boolean(r.error) || (r.data ?? []).length === 0, t).toBe(true);
    }
    expect((await a.client.rpc("rate_limit_hit", { p_key: "x", p_limit: 1, p_window_seconds: 60 })).error).toBeTruthy();
    expect((await a.client.rpc("extension_token_user", { p_hash: "x" })).error).toBeTruthy();
  });

  it("users can't set their own digest bookkeeping or role", async () => {
    expect((await a.client.from("profiles").update({ last_digest_at: new Date().toISOString() } as never).eq("id", a.id)).error).toBeTruthy();
    expect((await a.client.from("profiles").update({ role: "admin" } as never).eq("id", a.id)).error).toBeTruthy();
    expect((await a.client.from("profiles").update({ email_digest: true }).eq("id", a.id)).error).toBeNull();
  });

  it("error records never keep emails, phone numbers or query strings", async () => {
    const marker = `secmarker${Math.random().toString(36).replace(/[\d.]/g, "")}`;
    await recordError({ kind: "test", path: `/jobs/x?email=sec.a@example.com&m=${marker}`, method: "GET", error: new Error(`${marker} failed for sec.a@example.com +91 98765 43210`) });
    const { data } = await admin.from("app_errors").select("path, message").like("message", `%${marker}%`).single();
    expect(data!.path).toBe("/jobs/x");
    expect(data!.message).not.toContain("sec.a@example.com");
    expect(data!.message).not.toContain("98765");
    await admin.from("app_errors").delete().like("message", `%${marker}%`);
  });
});

describe("export, digest, delete", () => {
  it("export contains only the signed-in user's data and files", async () => {
    const zip = unzipSync(await exportUserData(a.client, a.id));
    const data = JSON.parse(strFromU8(zip["raasta-export.json"]));
    expect(data.vault.projects.map((p: { name: string }) => p.name)).toEqual(["Secret project"]);
    expect(data.applications).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain(`sec-${a.id}`); // token hashes are never exported
    expect(strFromU8(zip["uploads/resume.pdf"])).toBe("%PDF-1.4 synthetic resume");
    // B's export through B's own session has none of it.
    const other = JSON.parse(strFromU8(unzipSync(await exportUserData(b.client, b.id))["raasta-export.json"]));
    expect(other.vault.projects).toEqual([]);
    expect(other.applications).toEqual([]);
  });

  it("digest: opt-in only, one-click unsubscribe can't be forged", async () => {
    const sent: { to: string; subject: string }[] = [];
    const fake: SendEmail = async (m) => (sent.push({ to: m.to, subject: m.subject }), true);
    await admin.from("profiles").update({ email_digest: false }).eq("id", a.id);
    expect(await sendDigestTo(admin, a.id, fake)).toBe("skipped");
    await admin.from("profiles").update({ email_digest: true }).eq("id", a.id);
    expect(["sent", "nothing_new"]).toContain(await sendDigestTo(admin, a.id, fake));
    expect(sent.every((m) => m.to === a.email)).toBe(true);

    const t = unsubscribeToken(a.id, unsubscribeSecret());
    expect(verifyUnsubscribe(a.id, t, unsubscribeSecret())).toBe(true);
    expect(verifyUnsubscribe(b.id, t, unsubscribeSecret())).toBe(false);
    expect(verifyUnsubscribe(a.id, "x".repeat(32), unsubscribeSecret())).toBe(false);
  });

  it("delete: files purged, every row gone, other users untouched", async () => {
    await deleteAccount(a.id);
    for (const t of USER_TABLES) expect((await admin.from(t).select("user_id").eq("user_id", a.id)).data, t).toEqual([]);
    expect((await admin.from("profiles").select("id").eq("id", a.id)).data).toEqual([]);
    expect((await admin.storage.from("uploads").list(a.id)).data?.filter((f) => f.id)).toEqual([]);
    expect((await admin.auth.admin.getUserById(a.id)).data.user).toBeNull();
    expect((await admin.from("profiles").select("id").eq("id", b.id)).data).toHaveLength(1);
  });
});
