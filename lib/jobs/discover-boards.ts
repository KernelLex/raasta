import type { AtsType } from "./sources/ats";

/**
 * Board auto-discovery (BUILD.md §9.2): an apply URL on a known ATS host reveals the employer's board,
 * which becomes a free, employer-direct source.
 */
const PATTERNS: { ats: AtsType; re: RegExp }[] = [
  { ats: "greenhouse", re: /^https?:\/\/(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)/i },
  { ats: "lever", re: /^https?:\/\/jobs(?:\.eu)?\.lever\.co\/([a-z0-9_.-]+)/i },
  { ats: "ashby", re: /^https?:\/\/jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/i },
];

export function boardFromUrl(url: string | null | undefined): { ats: AtsType; token: string } | null {
  if (!url) return null;
  for (const { ats, re } of PATTERNS) {
    const m = url.match(re);
    if (m && m[1] && !["embed", "jobs", "api"].includes(m[1].toLowerCase())) return { ats, token: decodeURIComponent(m[1]).toLowerCase() };
  }
  return null;
}
