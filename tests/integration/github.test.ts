import { afterAll, describe, expect, it, vi } from "vitest";
import { defaultRunDeps } from "@/lib/ai";
import type { RunDeps } from "@/lib/ai/run";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import { githubFetch } from "@/lib/github/client";
import { importRepos, reposForUser } from "@/lib/github/import";
import { startTailorFor } from "@/lib/resume/start";
import { loadConfirmedVault, loadVaultDraft, saveVaultDraft } from "@/lib/vault/store";
import { fakeGithub, repoJson } from "../fixtures/github";
import { admin, createTestUser, deleteTestUsers } from "./helpers";

/** Phase 11 acceptance (BUILD.md §17): unverified drafts; unusable until confirmed; re-sync adds only new repos. */
afterAll(deleteTestUsers);

const LIST = "https://api.github.com/users/synthetic-dev/repos?type=owner&sort=pushed&per_page=100";
const detail = (name: string) => ({
  [`https://api.github.com/repos/synthetic-dev/${name}/languages`]: { status: 200, json: { Java: 9000 } },
  [`https://api.github.com/repos/synthetic-dev/${name}/readme`]: { status: 200, json: { content: Buffer.from(`# ${name}\nA Spring Boot app.`).toString("base64") } },
});
const provider = vi.fn<ProviderCall>(async (route, req) => {
  const name = /REPO: synthetic-dev\/(\S+)/.exec(req.messages[0].content as string)?.[1] ?? "x";
  return { text: JSON.stringify({ name, description: `${name} for colleges.`, tech: ["Java"], bullets: [`Built ${name} in Java.`] }), model: route.model, usage: emptyUsage(), stopReason: "end_turn" };
});
const deps: RunDeps = { checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 };

describe("GitHub import", () => {
  it("creates unverified drafts that nothing uses until confirmed; re-sync adds only new repos", async () => {
    const u = await createTestUser("github");
    let gh = fakeGithub({ [LIST]: { status: 200, json: [repoJson("library-app"), repoJson("weather-cli")] }, ...detail("library-app"), ...detail("weather-cli") });

    const first = await importRepos(u.client, u.id, "synthetic-dev", ["library-app", "weather-cli"], { run: deps, gh });
    expect(first).toEqual({ added: ["library-app", "weather-cli"], skipped: [], failed: [] });

    // Stored as unconfirmed GitHub drafts.
    const { data: rows } = await admin.from("projects").select("id, name, source, verified, repo_url").eq("user_id", u.id).order("sort");
    expect(rows?.map((r) => [r.name, r.source, r.verified])).toEqual([["library-app", "github", false], ["weather-cli", "github", false]]);
    const { data: bullets } = await admin.from("bullets").select("source, verified").eq("user_id", u.id);
    expect(bullets?.length).toBe(2);
    expect(bullets!.every((b) => b.source === "github" && b.verified === false)).toBe(true);

    // Not usable in tailoring (or any AI feature) yet.
    expect((await loadConfirmedVault(u.client, u.id)).projects).toEqual([]);
    expect(await startTailorFor(u.client, u.id, { jobId: crypto.randomUUID(), template: "classic" })).toEqual({ ok: false, error: "Add some experience or projects to your vault first." });

    // Re-sync: one new repo on GitHub → only that one is added.
    gh = fakeGithub({ [LIST]: { status: 200, json: [repoJson("portfolio-site"), repoJson("library-app"), repoJson("weather-cli")] }, ...detail("portfolio-site") });
    const listed = await reposForUser(u.client, u.id, "synthetic-dev", gh);
    expect(listed.map((r) => [r.name, r.inVault])).toEqual([["portfolio-site", false], ["library-app", true], ["weather-cli", true]]);
    const again = await importRepos(u.client, u.id, "synthetic-dev", ["portfolio-site", "library-app", "weather-cli"], { run: deps, gh });
    expect(again).toEqual({ added: ["portfolio-site"], skipped: ["library-app", "weather-cli"], failed: [] });
    expect((await admin.from("projects").select("id").eq("user_id", u.id)).data?.length).toBe(3);

    // The user confirms one project in the vault editor → it becomes usable.
    const vault = await loadVaultDraft(u.client, u.id);
    const confirmed = { ...vault, projects: vault.projects.map((p) => (p.name === "library-app" ? { ...p, verified: true, bullets: p.bullets.map((b) => ({ ...b, verified: true })) } : p)) };
    await saveVaultDraft(u.client, confirmed);
    const usable = await loadConfirmedVault(u.client, u.id);
    expect(usable.projects.map((p) => p.name)).toEqual(["library-app"]);
    expect(usable.projects[0].bullets.map((b) => b.text)).toEqual(["Built library-app in Java."]);
    // One import listing row per username.
    expect((await admin.from("github_imports").select("id").eq("user_id", u.id)).data?.length).toBe(1);
  });

  it.runIf(process.env.RUN_LIVE_AI === "1")("live: a real public account (GitHub's demo user) becomes one unverified draft", async () => {
    const u = await createTestUser("github-live");
    const gh = githubFetch(process.env.GITHUB_TOKEN || undefined);
    const repos = await reposForUser(u.client, u.id, "octocat", gh);
    expect(repos.length).toBeGreaterThan(0);
    const pick = repos.find((r) => !r.fork) ?? repos[0];
    const res = await importRepos(u.client, u.id, "octocat", [pick.name], { run: defaultRunDeps(), gh });
    expect(res.added).toHaveLength(1);
    const { data } = await admin.from("projects").select("source, verified, repo_url").eq("user_id", u.id).single();
    expect(data).toMatchObject({ source: "github", verified: false, repo_url: pick.url });
  });
});
