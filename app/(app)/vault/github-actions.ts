"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { requireUser } from "@/lib/auth/roles";
import { env } from "@/lib/env";
import { githubFetch, GithubError, usernameSchema } from "@/lib/github/client";
import { importRepos, MAX_REPOS_PER_RUN, reposForUser, type RepoRow } from "@/lib/github/import";
import { RATE_LIMITED, withinRateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/** GitHub import (BUILD.md §14/E4): list public repos, then draft the chosen ones as unconfirmed vault projects. */
export async function listGithubRepos(raw: string): Promise<{ ok: true; repos: RepoRow[] } | { ok: false; error: string }> {
  const user = await requireUser();
  const username = usernameSchema.safeParse(raw);
  if (!username.success) return { ok: false, error: username.error.issues[0]?.message ?? "Check the username." };
  if (!(await withinRateLimit(`gh-list:${user.id}`, 10))) return { ok: false, error: RATE_LIMITED };
  try {
    return { ok: true, repos: await reposForUser(await createClient(), user.id, username.data, githubFetch(env().GITHUB_TOKEN)) };
  } catch (err) {
    if (err instanceof GithubError) return { ok: false, error: err.userMessage };
    return { ok: false, error: "We couldn't reach GitHub. Try again in a minute." };
  }
}

const importSchema = z.object({ username: usernameSchema, names: z.array(z.string().min(1).max(100)).min(1).max(MAX_REPOS_PER_RUN, `Pick up to ${MAX_REPOS_PER_RUN} at a time.`) });

export async function importGithubRepos(input: z.input<typeof importSchema>): Promise<{ ok: true; added: string[]; skipped: string[]; failed: string[] } | { ok: false; error: string }> {
  const user = await requireUser();
  const parsed = importSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check your selection." };
  try {
    const res = await importRepos(await createClient(), user.id, parsed.data.username, parsed.data.names, { run: defaultRunDeps(), gh: githubFetch(env().GITHUB_TOKEN) });
    revalidatePath("/vault");
    return { ok: true, ...res };
  } catch (err) {
    if (err instanceof QuotaExceededError || err instanceof GithubError) return { ok: false, error: err.userMessage };
    return { ok: false, error: "The import didn't finish. Please try again." };
  }
}
