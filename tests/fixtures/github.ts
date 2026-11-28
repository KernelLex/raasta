import type { GithubFetch } from "@/lib/github/client";

/** Synthetic GitHub API responses for tests (no network). */
export const repoJson = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  full_name: `synthetic-dev/${name}`,
  html_url: `https://github.com/synthetic-dev/${name}`,
  description: "A library management app for colleges.",
  fork: false,
  archived: false,
  stargazers_count: 14,
  forks_count: 3,
  language: "Java",
  topics: ["spring-boot", "postgresql"],
  pushed_at: "2026-02-10T00:00:00Z",
  created_at: "2025-08-01T00:00:00Z",
  homepage: "",
  ...extra,
});

export function fakeGithub(routes: Record<string, { status: number; json: unknown }>): GithubFetch {
  return async (url) => routes[url] ?? { status: 404, json: null };
}
