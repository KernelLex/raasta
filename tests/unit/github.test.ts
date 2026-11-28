import { describe, expect, it, vi } from "vitest";
import type { RunDeps } from "@/lib/ai/run";
import { groundProjectDraft, runProjectDraft } from "@/lib/ai/tasks/github-project-draft";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import { GithubError, listRepos, repoDetails, usernameSchema, type GithubRepo } from "@/lib/github/client";
import { projectFromDraft, repoKey } from "@/lib/github/import";
import { confirmedOnly, vaultDraftSchema } from "@/lib/vault/draft";
import { fakeGithub, repoJson } from "../fixtures/github";

/** Phase 11 (BUILD.md §14/E4): public repos → unverified drafts; no invented metrics; unconfirmed never used. */
describe("GitHub client", () => {
  it("usernames, repo listing and errors", async () => {
    expect(usernameSchema.safeParse("synthetic-dev").success).toBe(true);
    expect(usernameSchema.safeParse("../etc").success).toBe(false);
    const gh = fakeGithub({ "https://api.github.com/users/synthetic-dev/repos?type=owner&sort=pushed&per_page=100": { status: 200, json: [repoJson("library-app"), repoJson("dotfiles", { fork: true })] } });
    const repos = await listRepos("synthetic-dev", gh);
    expect(repos.map((r) => [r.name, r.fork, r.stars])).toEqual([["library-app", false, 14], ["dotfiles", true, 14]]);
    await expect(listRepos("nobody-here", gh)).rejects.toBeInstanceOf(GithubError);
  });

  it("README is decoded and languages sorted by size", async () => {
    const gh = fakeGithub({
      "https://api.github.com/repos/synthetic-dev/library-app/languages": { status: 200, json: { CSS: 200, Java: 9000, HTML: 800 } },
      "https://api.github.com/repos/synthetic-dev/library-app/readme": { status: 200, json: { content: Buffer.from("# Library app\nTracks 300 books.").toString("base64"), encoding: "base64" } },
    });
    expect(await repoDetails("synthetic-dev/library-app", gh)).toEqual({ languages: ["Java", "HTML", "CSS"], readme: "# Library app\nTracks 300 books." });
  });
});

describe("project drafts", () => {
  const repo: GithubRepo = { name: "library-app", fullName: "synthetic-dev/library-app", url: "https://github.com/synthetic-dev/library-app", description: "A library management app.", fork: false, archived: false, stars: 14, forks: 3, language: "Java", topics: ["spring-boot"], pushedAt: "2026-02-10T00:00:00Z", createdAt: "2025-08-01T00:00:00Z", homepage: "" };
  const details = { languages: ["Java", "HTML"], readme: "Spring Boot app with PostgreSQL. Tracks 300 books." };

  it("never invents metrics: only README numbers and star/fork counts survive; tech must be in the repo", () => {
    const g = groundProjectDraft(
      {
        name: "Library App",
        description: "Tracks books for a college library.",
        tech: ["Java", "Spring Boot", "PostgreSQL", "Kubernetes"],
        bullets: ["Built a Spring Boot app that tracks 300 books.", "Cut checkout time by 40% for 2,000 students.", "Earned 14 stars on GitHub.", "Designed the PostgreSQL schema."],
      },
      repo,
      details,
    );
    expect(g.bullets).toEqual(["Built a Spring Boot app that tracks 300 books.", "Earned 14 stars on GitHub.", "Designed the PostgreSQL schema."]);
    expect(g.tech).toEqual(["Java", "Spring Boot", "PostgreSQL"]);
  });

  it("the README is passed as untrusted content; the draft becomes an unconfirmed github project", async () => {
    const provider = vi.fn<ProviderCall>(async (route) => ({ text: JSON.stringify({ name: "Library App", description: "d", tech: ["Java"], bullets: ["Built it in Java."] }), model: route.model, usage: emptyUsage(), stopReason: "end_turn" }));
    const deps: RunDeps = { checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 };
    const { draft } = await runProjectDraft(repo, details, "u1", deps);
    expect(provider.mock.calls[0][1].messages[0].content).toMatch(/<untrusted[^>]*github_readme/);
    const p = projectFromDraft(repo, draft, Date.parse("2026-11-28"));
    expect(p).toMatchObject({ source: "github", verified: false, repo_url: repo.url, start: "2025-08", end: "2026-02", tech: ["Java"] });
    expect(p.bullets.every((b) => b.source === "github" && !b.verified)).toBe(true);
    expect(projectFromDraft({ ...repo, pushedAt: "2026-11-20T00:00:00Z" }, draft, Date.parse("2026-11-28")).end).toBe(""); // still active
  });

  it("repo links compare loosely", () => {
    expect(repoKey("https://github.com/Synthetic-Dev/library-app/")).toBe(repoKey("github.com/synthetic-dev/library-app.git"));
  });
});

describe("unconfirmed drafts are never used", () => {
  it("confirmedOnly drops unverified items and bullets", () => {
    const v = vaultDraftSchema.parse({
      basics: {},
      projects: [
        { name: "Mine", source: "manual", bullets: [{ text: "Real point." }, { text: "Draft point.", source: "github", verified: false }] },
        { name: "From GitHub", source: "github", verified: false, bullets: [{ text: "Drafted.", source: "github", verified: false }] },
      ],
    });
    const c = confirmedOnly(v);
    expect(c.projects.map((p) => p.name)).toEqual(["Mine"]);
    expect(c.projects[0].bullets.map((b) => b.text)).toEqual(["Real point."]);
  });
});
