"use client";

import { FolderGit2, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { importGithubRepos, listGithubRepos } from "@/app/(app)/vault/github-actions";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/field";
import type { RepoRow } from "@/lib/github/import";
import { formatDate } from "@/lib/format/date";

const MAX = 6;

/** Import projects from public GitHub repos (BUILD.md §14/E4). They arrive as drafts you confirm in the vault. */
export function GithubImport({ savedUsername }: { savedUsername: string }) {
  const router = useRouter();
  const [username, setUsername] = useState(savedUsername);
  const [repos, setRepos] = useState<RepoRow[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [listing, startList] = useTransition();
  const [importing, startImport] = useTransition();

  const list = () =>
    startList(async () => {
      setError(null);
      const res = await listGithubRepos(username);
      if (!res.ok) return setError(res.error);
      setRepos(res.repos);
      setPicked(new Set());
    });

  const run = () =>
    startImport(async () => {
      setError(null);
      const res = await importGithubRepos({ username, names: [...picked] });
      if (!res.ok) return setError(res.error);
      const parts = [res.added.length ? `Added ${res.added.length} project${res.added.length === 1 ? "" : "s"} as drafts. Check them below, then confirm.` : "Nothing new to add."];
      if (res.failed.length) parts.push(`Couldn't read: ${res.failed.join(", ")}.`);
      toast(parts.join(" "));
      setRepos((rs) => rs?.map((r) => (res.added.length && picked.has(r.name) && !res.failed.includes(r.name) ? { ...r, inVault: true } : r)) ?? null);
      setPicked(new Set());
      router.refresh();
    });

  const fresh = repos?.filter((r) => !r.inVault) ?? [];

  return (
    <details className="group rounded-card border border-border bg-card" open={Boolean(repos)}>
      <summary className="flex cursor-pointer select-none items-center gap-2 px-5 py-4 text-body font-medium">
        <FolderGit2 className="size-4 stroke-[1.5]" aria-hidden /> Import projects from GitHub
      </summary>
      <div className="flex flex-col gap-4 border-t border-border px-5 py-4">
        <p className="text-meta text-muted-foreground">We read your public repos and draft a project for each one you pick. Nothing is used in your resumes until you confirm it.</p>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            list();
          }}
        >
          <label className="flex min-w-48 flex-1 flex-col gap-1.5 text-meta font-medium">
            GitHub username
            <Input value={username} onChange={(e) => setUsername(e.target.value.trim())} placeholder="your-username" autoComplete="off" spellCheck={false} />
          </label>
          <Button type="submit" variant="secondary" disabled={listing || !username}>
            {listing ? "Looking…" : repos ? "Check for new repos" : "Show my repos"}
          </Button>
        </form>
        {error ? <p className="text-meta text-destructive">{error}</p> : null}

        {repos ? (
          repos.length === 0 ? (
            <p className="text-meta text-muted-foreground">No public repos on this account.</p>
          ) : (
            <>
              <ul className="flex max-h-96 flex-col divide-y divide-border overflow-y-auto rounded-control border border-border" aria-label="Your repositories">
                {repos.map((r) => (
                  <li key={r.name}>
                    <label className={`flex items-start gap-3 px-4 py-3 ${r.inVault ? "opacity-60" : "cursor-pointer"}`}>
                      <input
                        type="checkbox"
                        className="mt-1 accent-[var(--primary)]"
                        disabled={r.inVault || (!picked.has(r.name) && picked.size >= MAX)}
                        checked={picked.has(r.name)}
                        onChange={(e) =>
                          setPicked((p) => {
                            const n = new Set(p);
                            if (e.target.checked) n.add(r.name);
                            else n.delete(r.name);
                            return n;
                          })
                        }
                        aria-label={r.name}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-body font-medium">{r.name}</span>
                          {r.inVault ? <Chip>In your vault</Chip> : null}
                          {r.fork ? <Chip>Fork</Chip> : null}
                        </span>
                        {r.description ? <span className="block truncate text-meta text-muted-foreground">{r.description}</span> : null}
                        <span className="flex gap-3 text-meta text-muted-foreground">
                          {r.language ? <span>{r.language}</span> : null}
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Star className="size-3 stroke-[1.5]" aria-hidden /> {r.stars}
                          </span>
                          {r.pushedAt ? <span>Updated {formatDate(r.pushedAt, { month: "short", year: "numeric" })}</span> : null}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="secondary" onClick={run} disabled={importing || picked.size === 0}>
                  {importing ? "Drafting projects…" : `Import ${picked.size || ""} selected`.replace("  ", " ")}
                </Button>
                <p className="text-meta text-muted-foreground">
                  {fresh.length === 0 ? "Everything here is already in your vault." : `Up to ${MAX} at a time.`}
                </p>
              </div>
            </>
          )
        ) : null}
      </div>
    </details>
  );
}
