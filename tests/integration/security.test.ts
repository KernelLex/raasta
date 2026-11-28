import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { syncAdminRole } from "@/lib/auth/admin-sync";
import { admin, createTestUser, deleteTestUsers, type TestUser } from "./helpers";

/** Phase 0 acceptance: RLS cross-user isolation, role is not user-writable, admin assignment rule. */
let a: TestUser;
let b: TestUser;
let aExperienceId: string;

beforeAll(async () => {
  a = await createTestUser("a");
  b = await createTestUser("b");
  const { data, error } = await a.client
    .from("experiences")
    .insert({ user_id: a.id, company: "Synthetic Co", title: "Intern", source: "manual" })
    .select("id")
    .single();
  if (error || !data) throw new Error(`seed failed: ${error?.message}`);
  aExperienceId = data.id;
});

afterAll(deleteTestUsers);

describe("RLS: users can't touch each other's data", () => {
  it("B cannot read A's vault rows", async () => {
    const { data } = await b.client.from("experiences").select("id").eq("id", aExperienceId);
    expect(data).toEqual([]);
  });

  it("B cannot update or delete A's rows", async () => {
    const upd = await b.client.from("experiences").update({ title: "Hacked" }).eq("id", aExperienceId).select("id");
    expect(upd.data ?? []).toEqual([]);
    const del = await b.client.from("experiences").delete().eq("id", aExperienceId).select("id");
    expect(del.data ?? []).toEqual([]);
    const check = await admin.from("experiences").select("title").eq("id", aExperienceId).single();
    expect(check.data?.title).toBe("Intern");
  });

  it("B cannot insert rows owned by A", async () => {
    const { error } = await b.client.from("experiences").insert({ user_id: a.id, company: "X", title: "Y", source: "manual" });
    expect(error).not.toBeNull();
  });

  it("B cannot read A's profile", async () => {
    const { data } = await b.client.from("profiles").select("id").eq("id", a.id);
    expect(data).toEqual([]);
  });

  it("users cannot read ops tables or write tasks", async () => {
    const usage = await a.client.from("ai_usage").select("id").limit(1);
    expect(usage.data ?? []).toEqual([]);
    const task = await a.client.from("tasks").insert({ user_id: a.id, type: "x" });
    expect(task.error).not.toBeNull();
  });

  it("signed-out visitors can read nothing", async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
    const { data } = await anon.from("profiles").select("id").limit(1);
    expect(data ?? []).toEqual([]);
  });

  it("storage: own folder only", async () => {
    const pdf = { upsert: true, contentType: "application/pdf" };
    const own = await a.client.storage.from("uploads").upload(`${a.id}/hello.pdf`, new Blob(["%PDF-1.4"], { type: "application/pdf" }), pdf);
    expect(own.error).toBeNull();
    const other = await b.client.storage.from("uploads").upload(`${a.id}/evil.pdf`, new Blob(["%PDF-1.4"], { type: "application/pdf" }), pdf);
    expect(other.error).not.toBeNull();
    const list = await b.client.storage.from("uploads").list(a.id);
    expect(list.data ?? []).toEqual([]);
    // Only PDF and DOCX are accepted (Phase 1 bucket limits).
    const txt = await a.client.storage.from("uploads").upload(`${a.id}/notes.txt`, new Blob(["hi"], { type: "text/plain" }));
    expect(txt.error).not.toBeNull();
  });
});

describe("profiles.role", () => {
  it("a user cannot make themselves admin", async () => {
    const { error } = await a.client.from("profiles").update({ role: "admin" }).eq("id", a.id);
    expect(error).not.toBeNull();
    const check = await admin.from("profiles").select("role").eq("id", a.id).single();
    expect(check.data?.role).toBe("user");
  });

  it("a user cannot change their plan, but can change their name", async () => {
    const plan = await a.client.from("profiles").update({ plan: "pro" }).eq("id", a.id);
    expect(plan.error).not.toBeNull();
    const name = await a.client.from("profiles").update({ full_name: "Renamed" }).eq("id", a.id);
    expect(name.error).toBeNull();
  });
});

describe("admin assignment (BUILD.md §15)", () => {
  it("a verified email in ADMIN_EMAILS becomes admin; others don't; unverified never does", async () => {
    const listed = await createTestUser("listed");
    const unlisted = await createTestUser("unlisted");
    const unverified = await createTestUser("unverified", { confirmed: false, signIn: false });
    const adminList = [listed.email, unverified.email];

    for (const u of [listed, unlisted, unverified]) {
      const { data } = await admin.auth.admin.getUserById(u.id);
      await syncAdminRole(data.user!, adminList);
    }

    const roles = await admin.from("profiles").select("id, role").in("id", [listed.id, unlisted.id, unverified.id]);
    const byId = Object.fromEntries((roles.data ?? []).map((r) => [r.id, r.role]));
    expect(byId[listed.id]).toBe("admin");
    expect(byId[unlisted.id]).toBe("user");
    expect(byId[unverified.id]).toBe("user");

    // Removing the email from the list demotes on next sign-in.
    const { data } = await admin.auth.admin.getUserById(listed.id);
    await syncAdminRole(data.user!, []);
    const after = await admin.from("profiles").select("role").eq("id", listed.id).single();
    expect(after.data?.role).toBe("user");
  });
});
