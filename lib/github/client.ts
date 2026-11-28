import { z } from "zod";

/**
 * GitHub public API (BUILD.md §14/E4): a user's public repos, plus languages, topics and README for the ones they
 * pick. GITHUB_TOKEN (optional) only raises rate limits; no private repos are read.
 */
export const usernameSchema = z.string().trim().regex(/^[a-z\d](?:[a-z\d-]{0,38})$/i, "That doesn't look like a GitHub username.");

const repoSchema = z.object({
  name: z.string(),
  full_name: z.string(),
  html_url: z.string(),
  description: z.string().nullish(),
  fork: z.boolean(),
  archived: z.boolean().default(false),
  stargazers_count: z.number(),
  forks_count: z.number(),
  language: z.string().nullish(),
  topics: z.array(z.string()).default([]),
  pushed_at: z.string().nullish(),
  created_at: z.string().nullish(),
  homepage: z.string().nullish(),
});
export type GithubRepo = { name: string; fullName: string; url: string; description: string; fork: boolean; archived: boolean; stars: number; forks: number; language: string | null; topics: string[]; pushedAt: string | null; createdAt: string | null; homepage: string };

export type GithubFetch = (url: string, accept?: string) => Promise<{ status: number; json: unknown }>;

export function githubFetch(token?: string): GithubFetch {
  return async (url, accept = "application/vnd.github+json") => {
    const res = await fetch(url, {
      headers: { accept, "x-github-api-version": "2022-11-28", "user-agent": "Raasta (career assistant)", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(15_000),
    });
    return { status: res.status, json: res.status === 200 ? await res.json() : null };
  };
}

export class GithubError extends Error {
  constructor(readonly userMessage: string) {
    super(userMessage);
    this.name = "GithubError";
  }
}

/** Public, non-fork repos first (forks are listed but marked), most recently pushed first. */
export async function listRepos(username: string, gh: GithubFetch): Promise<GithubRepo[]> {
  const res = await gh(`https://api.github.com/users/${encodeURIComponent(username)}/repos?type=owner&sort=pushed&per_page=100`);
  if (res.status === 404) throw new GithubError("We couldn't find that GitHub user.");
  if (res.status === 403 || res.status === 429) throw new GithubError("GitHub is busy right now. Try again in a few minutes.");
  if (res.status !== 200) throw new GithubError("We couldn't reach GitHub. Try again in a minute.");
  const rows = z.array(repoSchema).safeParse(res.json);
  if (!rows.success) throw new GithubError("GitHub sent something unexpected.");
  return rows.data.map((r) => ({
    name: r.name,
    fullName: r.full_name,
    url: r.html_url,
    description: r.description ?? "",
    fork: r.fork,
    archived: r.archived,
    stars: r.stargazers_count,
    forks: r.forks_count,
    language: r.language ?? null,
    topics: r.topics,
    pushedAt: r.pushed_at ?? null,
    createdAt: r.created_at ?? null,
    homepage: r.homepage ?? "",
  }));
}

/** Languages (by size) and the README text (capped) for one repo. */
export async function repoDetails(fullName: string, gh: GithubFetch): Promise<{ languages: string[]; readme: string }> {
  const [langs, readme] = await Promise.all([gh(`https://api.github.com/repos/${fullName}/languages`), gh(`https://api.github.com/repos/${fullName}/readme`)]);
  const languages = Object.entries((langs.json as Record<string, number> | null) ?? {})
    .sort((a, b) => b[1] - a[1])
    .map(([l]) => l)
    .slice(0, 8);
  const content = (readme.json as { content?: string; encoding?: string } | null)?.content;
  const text = content ? Buffer.from(content, "base64").toString("utf8") : "";
  return { languages, readme: text.slice(0, 8000) };
}
