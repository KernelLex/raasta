import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as answers } from "@/app/api/extension/answers/route";
import { POST as applied } from "@/app/api/extension/applied/route";
import { GET as me } from "@/app/api/extension/me/route";
import { GET as resume } from "@/app/api/extension/resume/[versionId]/route";
import { GET as task } from "@/app/api/extension/task/[id]/route";
import { findJobForUrl } from "@/lib/extension/server";
import { generateExtensionToken, hashExtensionToken } from "@/lib/extension/token";
import { masterResume } from "@/lib/resume/master";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";
import { admin, createTestUser, deleteTestUsers, type TestUser } from "./helpers";

/**
 * /api/extension/* against the real database (BUILD.md §12.3, D-016): bearer tokens, revocation, and that a token
 * only ever reaches its own user's data even though the handlers use the secret key. No AI calls.
 */
const BASE = "http://localhost:3000/api/extension";
const noParams = { params: Promise.resolve({}) };
const req = (path: string, token: string | null, body?: unknown) =>
  new Request(`${BASE}/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

let a: TestUser;
let b: TestUser;
let tokenA = "";
let tokenB = "";
const jobOf: Record<string, string> = {};
const versionOf: Record<string, string> = {};

async function tokenFor(user: TestUser) {
  const { token, hash } = generateExtensionToken();
  // Users create their own tokens through RLS (only the hash is stored).
  const { error } = await user.client.from("extension_tokens").insert({ user_id: user.id, token_hash: hash, label: "test" });
  if (error) throw error;
  return token;
}

beforeAll(async () => {
  a = await createTestUser("ext-a");
  b = await createTestUser("ext-b");
  tokenA = await tokenFor(a);
  tokenB = await tokenFor(b);
  for (const u of [a, b]) {
    const tag = randomBytes(3).toString("hex");
    const { data: job } = await admin
      .from("jobs")
      .insert({ source: "user", source_job_id: `9${tag.replace(/\D/g, "1")}`, dedupe_key: `user:${u.id}:ext-${tag}`, added_by: u.id, title: "Synthetic Role", company: "Synthetic Co", ats_type: "greenhouse", ats_board_token: `synthetic-${tag}`, apply_url: `https://job-boards.greenhouse.io/synthetic-${tag}/jobs/777`, is_active: true, sources: ["user"] })
      .select("id")
      .single();
    jobOf[u.id] = job!.id;
    const { data: v } = await admin
      .from("resume_versions")
      .insert({ user_id: u.id, job_id: job!.id, kind: "tailored", doc: masterResume(vaultDraftSchema.parse(FIXTURES[0].truth)), provenance: { b1: { source_ids: [], status: "unverified", reasons: ["x"] } }, status: "ready" })
      .select("id")
      .single();
    versionOf[u.id] = v!.id;
  }
  await admin.from("vault_basics").upsert({ user_id: a.id, full_name: "Asha Verma", location: "Pune", application_defaults: { notice_period: "Immediate joiner" } });
});

afterAll(async () => {
  await admin.from("jobs").delete().in("id", Object.values(jobOf));
  await deleteTestUsers();
});

describe("extension API auth", () => {
  it("rejects missing, malformed, unknown and revoked tokens", async () => {
    expect((await me(req("me", null), noParams)).status).toBe(401);
    expect((await me(req("me", "not-a-token"), noParams)).status).toBe(401);
    expect((await me(req("me", `rst_${randomBytes(32).toString("base64url")}`), noParams)).status).toBe(401);

    const ok = await me(req("me", tokenA), noParams);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ name: "Test" });
    const { data: row } = await admin.from("extension_tokens").select("last_used_at").eq("user_id", a.id).single();
    expect(row?.last_used_at).toBeTruthy();

    const temp = await tokenFor(a);
    expect((await me(req("me", temp), noParams)).status).toBe(200);
    // The user revokes it (Settings → Revoke); it stops working at once.
    const { error } = await a.client.from("extension_tokens").update({ revoked_at: new Date().toISOString() }).eq("token_hash", hashExtensionToken(temp));
    expect(error).toBeNull();
    expect((await me(req("me", temp), noParams)).status).toBe(401);
  });

  it("users can't see or create tokens for someone else", async () => {
    expect((await b.client.from("extension_tokens").select("id").eq("user_id", a.id)).data).toEqual([]);
    const { hash } = generateExtensionToken();
    const { error } = await b.client.from("extension_tokens").insert({ user_id: a.id, token_hash: hash });
    expect(error).toBeTruthy();
    // token_hash is not readable-and-writable by users beyond their own rows; last_used_at isn't user-writable.
    const sneaky = await a.client.from("extension_tokens").update({ last_used_at: null } as never).eq("user_id", a.id).select("id");
    expect(sneaky.error).toBeTruthy();
  });

  it("rate limiter: fixed window per key", async () => {
    const key = `test:${randomBytes(4).toString("hex")}`;
    const hits = [];
    for (let i = 0; i < 3; i++) hits.push((await admin.rpc("rate_limit_hit", { p_key: key, p_limit: 2, p_window_seconds: 60 })).data);
    expect(hits).toEqual([true, true, false]);
    await admin.from("rate_limits").delete().eq("key", key);
  });
});

describe("a token only reaches its own user's data", () => {
  it("jobs: another user's private job is never matched", async () => {
    const { data: bJob } = await admin.from("jobs").select("apply_url").eq("id", jobOf[b.id]).single();
    expect(await findJobForUrl(admin, a.id, bJob!.apply_url!)).toBeNull();
    expect((await findJobForUrl(admin, b.id, bJob!.apply_url!))?.id).toBe(jobOf[b.id]);
  });

  it("resume: other users get 404; unverified resumes get 409", async () => {
    expect((await resume(req(`resume/${versionOf[b.id]}`, tokenA), { params: Promise.resolve({ versionId: versionOf[b.id] }) })).status).toBe(404);
    expect((await resume(req(`resume/${versionOf[a.id]}`, tokenA), { params: Promise.resolve({ versionId: versionOf[a.id] }) })).status).toBe(409);
  });

  it("tasks: only your own", async () => {
    const { data: t } = await admin.from("tasks").insert({ user_id: b.id, type: "tailor_resume", status: "running", progress: 40 }).select("id").single();
    expect((await task(req(`task/${t!.id}`, tokenA), { params: Promise.resolve({ id: t!.id }) })).status).toBe(404);
    const mine = await task(req(`task/${t!.id}`, tokenB), { params: Promise.resolve({ id: t!.id }) });
    expect(await mine.json()).toMatchObject({ status: "running", progress: 40 });
  });

  it("applied: logs your own application via the extension; never someone else's job or resume", async () => {
    expect((await applied(req("applied", tokenA, { jobId: jobOf[b.id], versionId: null, url: "https://example.com/x" }), noParams)).status).toBe(404);
    expect((await applied(req("applied", tokenA, { jobId: jobOf[a.id], versionId: versionOf[b.id], url: "https://example.com/x" }), noParams)).status).toBe(404);
    const res = await applied(req("applied", tokenA, { jobId: jobOf[a.id], versionId: versionOf[a.id], url: "https://example.com/x" }), noParams);
    expect(res.status).toBe(200);
    const { data: app } = await admin.from("applications").select("status, via, resume_version_id").eq("user_id", a.id).eq("job_id", jobOf[a.id]).single();
    expect(app).toMatchObject({ status: "applied", via: "extension", resume_version_id: versionOf[a.id] });
  });

  it("answers: sensitive questions refused and standard ones from the user's own answers, with no AI call", async () => {
    const before = (await admin.from("ai_usage").select("id", { count: "exact", head: true }).eq("user_id", a.id)).count ?? 0;
    const res = await answers(
      req("answers", tokenA, {
        jobId: jobOf[a.id],
        questions: [
          { id: "q1", label: "Gender" },
          { id: "q2", label: "What is your notice period?" },
          { id: "q3", label: "Expected CTC" },
          { id: "q4", label: "Where are you based?" },
        ],
      }),
      noParams,
    );
    expect(res.status).toBe(200);
    expect((await res.json()).answers).toEqual([
      { id: "q1", kind: "sensitive", answer: null, status: "sensitive", reasons: [] },
      { id: "q2", kind: "standard", answer: "Immediate joiner", status: "ok", reasons: [] },
      { id: "q3", kind: "standard", answer: null, status: "missing", reasons: ["Add this to your standard answers in Raasta."] },
      { id: "q4", kind: "standard", answer: "Pune", status: "ok", reasons: [] },
    ]);
    const after = (await admin.from("ai_usage").select("id", { count: "exact", head: true }).eq("user_id", a.id)).count ?? 0;
    expect(after).toBe(before);
    // Someone else's job: 404.
    expect((await answers(req("answers", tokenA, { jobId: jobOf[b.id], questions: [{ id: "q", label: "Why us?" }] }), noParams)).status).toBe(404);
  });
});
