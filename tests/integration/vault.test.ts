import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { vaultDraftSchema, type VaultDraft } from "@/lib/vault/draft";
import { buildSavePayload, loadVaultDraft, saveVaultDraft } from "@/lib/vault/store";
import { FIXTURES } from "../fixtures/resumes/truth";
import { admin, createTestUser, deleteTestUsers, type TestUser } from "./helpers";

/** Phase 1 acceptance: edits persist; save_vault is atomic, keeps ids, and stays inside RLS. */
let a: TestUser;
let b: TestUser;
const truth = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "midlevel")!.truth);

const strip = (d: VaultDraft) => JSON.parse(JSON.stringify(d, (k, v) => (k === "id" ? undefined : v)));

beforeAll(async () => {
  a = await createTestUser("vault-a");
  b = await createTestUser("vault-b");
});
afterAll(deleteTestUsers);

describe("save_vault round trip", () => {
  it("saves a whole vault and reads back exactly what was saved", async () => {
    await saveVaultDraft(a.client, truth);
    const loaded = await loadVaultDraft(a.client, a.id);
    expect(strip(loaded)).toEqual(strip(truth));
    // Year-only dates stay year-only.
    expect(loaded.education[0]).toMatchObject({ start: "2016", end: "2020" });
    expect(loaded.experiences[0]).toMatchObject({ start: "2023-04", is_current: true, end: "" });
  });

  it("links canonical skills and writes bullet metrics and the missing-info rows", async () => {
    const skills = await admin.from("user_skills").select("raw_name, skill_id").eq("user_id", a.id);
    expect(skills.data?.every((s) => s.skill_id !== null)).toBe(true);
    const bullets = await admin.from("bullets").select("text, metrics, skills").eq("user_id", a.id).ilike("text", "Led a team%").single();
    expect(bullets.data?.metrics).toEqual(expect.arrayContaining(["4", "35%"]));
    const k8s = await admin.from("bullets").select("skills").eq("user_id", a.id).ilike("text", "Moved 12 services%").single();
    expect(k8s.data?.skills?.sort()).toEqual(["AWS", "Kubernetes"]);
    const missing = await admin.from("missing_info").select("code").eq("user_id", a.id);
    expect(missing.data).toEqual([]);
  });

  it("edits, reorders and deletes while keeping ids stable", async () => {
    const before = await loadVaultDraft(a.client, a.id);
    const [kestrel, tealbox] = before.experiences;
    const keptBullet = kestrel.bullets[0];

    const edited: VaultDraft = {
      ...before,
      experiences: [
        { ...tealbox, title: "Software Engineer II" },
        { ...kestrel, bullets: [keptBullet, { text: "Ran the on-call rotation for 6 services.", source: "manual", verified: true }] },
      ],
      certifications: [],
      basics: { ...before.basics, phone: "" },
    };
    await saveVaultDraft(a.client, edited);
    const after = await loadVaultDraft(a.client, a.id);

    expect(after.experiences.map((e) => e.id)).toEqual([tealbox.id, kestrel.id]);
    expect(after.experiences[0].title).toBe("Software Engineer II");
    expect(after.experiences[1].bullets.map((x) => x.text)).toEqual([keptBullet.text, "Ran the on-call rotation for 6 services."]);
    expect(after.experiences[1].bullets[0].id).toBe(keptBullet.id);
    expect(after.certifications).toEqual([]);

    const gone = await admin.from("bullets").select("id").in("id", kestrel.bullets.slice(1).map((x) => x.id!));
    expect(gone.data).toEqual([]);
    const missing = await admin.from("missing_info").select("code").eq("user_id", a.id);
    expect(missing.data?.map((m) => m.code)).toEqual(["missing_phone"]);
  });
});

describe("save_vault stays inside RLS", () => {
  it("another user can't overwrite your items by reusing their ids", async () => {
    const aVault = await loadVaultDraft(a.client, a.id);
    const stolen = { ...vaultDraftSchema.parse({ basics: { full_name: "B" } }), experiences: [{ ...aVault.experiences[0], title: "Hijacked" }] };
    await expect(saveVaultDraft(b.client, stolen)).rejects.toThrow();
    const check = await admin.from("experiences").select("title").eq("id", aVault.experiences[0].id!).single();
    expect(check.data?.title).not.toBe("Hijacked");
  });

  it("another user's save never deletes your rows", async () => {
    await saveVaultDraft(b.client, vaultDraftSchema.parse({ basics: { full_name: "B" } }));
    const count = await admin.from("experiences").select("id", { count: "exact", head: true }).eq("user_id", a.id);
    expect(count.count).toBe(2);
  });

  it("signed-out callers can't use save_vault", async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
    const { payload } = await buildSavePayload(a.client, truth);
    const { error } = await anon.rpc("save_vault", { p: payload as never });
    expect(error).not.toBeNull();
  });
});
