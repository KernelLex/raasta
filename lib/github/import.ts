import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RunDeps } from "@/lib/ai/run";
import { runProjectDraft } from "@/lib/ai/tasks/github-project-draft";
import type { Database, Json } from "@/lib/supabase/database.types";
import type { Project, VaultDraft } from "@/lib/vault/draft";
import { loadVaultDraft, saveVaultDraft } from "@/lib/vault/store";
import { listRepos, repoDetails, type GithubFetch, type GithubRepo } from "./client";

/**
 * GitHub import (BUILD.md §14/E4). Runs as the user (save_vault needs their session). New projects are saved as
 * unconfirmed drafts (source "github", verified false) and stay out of every AI feature until the user confirms
 * them in the vault. Repos already in the vault are never imported twice.
 */
type Db = SupabaseClient<Database>;
export const MAX_REPOS_PER_RUN = 6;

export const repoKey = (url: string) => url.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\.git$/, "").replace(/\/+$/, "");
const month = (iso: string | null) => (iso ? iso.slice(0, 7) : "");

export type RepoRow = GithubRepo & { inVault: boolean };

/** The user's public repos, marked when they're already in the vault (re-sync shows only new ones as choosable). */
export async function reposForUser(db: Db, userId: string, username: string, gh: GithubFetch): Promise<RepoRow[]> {
  const [repos, vault] = await Promise.all([listRepos(username, gh), loadVaultDraft(db, userId)]);
  const have = new Set(vault.projects.map((p) => repoKey(p.repo_url)).filter(Boolean));
  // One row per (user, username): the last listing, for "check for new repos".
  const row = { user_id: userId, username, repos: repos.map((r) => ({ name: r.name, url: r.url })) as unknown as Json, imported_at: new Date().toISOString() };
  const { data: prev } = await db.from("github_imports").select("id").eq("user_id", userId).eq("username", username).limit(1).maybeSingle();
  if (prev) await db.from("github_imports").update(row).eq("id", prev.id).eq("user_id", userId);
  else await db.from("github_imports").insert(row);
  return repos.map((r) => ({ ...r, inVault: have.has(repoKey(r.url)) }));
}

export function projectFromDraft(repo: GithubRepo, draft: { name: string; description: string; tech: string[]; bullets: string[] }, now = Date.now()): Project {
  // A repo pushed in the last 60 days counts as ongoing (no end date).
  const recent = repo.pushedAt ? now - Date.parse(repo.pushedAt) < 60 * 86_400_000 : false;
  return {
    name: draft.name.slice(0, 160),
    url: repo.homepage.slice(0, 500),
    repo_url: repo.url,
    tech: draft.tech.slice(0, 40),
    start: month(repo.createdAt),
    end: recent ? "" : month(repo.pushedAt),
    description: draft.description.slice(0, 2000),
    source: "github",
    verified: false,
    bullets: draft.bullets.map((text) => ({ text, source: "github" as const, verified: false })),
  };
}

export async function importRepos(db: Db, userId: string, username: string, names: string[], deps: { run: RunDeps; gh: GithubFetch }) {
  const repos = await listRepos(username, deps.gh);
  const vault = await loadVaultDraft(db, userId);
  const have = new Set(vault.projects.map((p) => repoKey(p.repo_url)).filter(Boolean));
  const wanted = new Set(names);
  const chosen = repos.filter((r) => wanted.has(r.name));
  const fresh = chosen.filter((r) => !have.has(repoKey(r.url))).slice(0, MAX_REPOS_PER_RUN);
  const skipped = chosen.filter((r) => have.has(repoKey(r.url))).map((r) => r.name);

  const results = await Promise.allSettled(
    fresh.map(async (repo) => {
      const details = await repoDetails(repo.fullName, deps.gh);
      const { draft } = await runProjectDraft(repo, details, userId, deps.run);
      return projectFromDraft(repo, draft);
    }),
  );
  const added: Project[] = [];
  const failed: string[] = [];
  results.forEach((r, i) => (r.status === "fulfilled" ? added.push(r.value) : failed.push(fresh[i].name)));
  // A quota stop on every repo is the user's limit, not a GitHub problem: surface it.
  const quota = results.find((r) => r.status === "rejected" && (r.reason as Error)?.name === "QuotaExceededError");
  if (!added.length && quota && quota.status === "rejected") throw quota.reason;

  if (added.length) {
    const next: VaultDraft = { ...vault, projects: [...vault.projects, ...added] };
    await saveVaultDraft(db, next);
  }
  return { added: added.map((p) => p.name), skipped, failed };
}
