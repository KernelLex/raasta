import type { AtsType } from "./sources/ats";

/**
 * Board auto-discovery (BUILD.md §9.2, §9A.3): an apply URL on a known ATS host reveals the employer's board,
 * which becomes a free, employer-direct source.
 */
const PATTERNS: { ats: AtsType; re: RegExp }[] = [
  { ats: "greenhouse", re: /^https?:\/\/(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)/i },
  { ats: "lever", re: /^https?:\/\/jobs(?:\.eu)?\.lever\.co\/([a-z0-9_.-]+)/i },
  { ats: "ashby", re: /^https?:\/\/jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/i },
  // apply.workable.com/{account}/j/{code}; the bare /j/{code} short link names no account.
  { ats: "workable", re: /^https?:\/\/apply\.workable\.com\/([a-z0-9_-]+)/i },
  { ats: "smartrecruiters", re: /^https?:\/\/(?:jobs|careers)\.smartrecruiters\.com\/([a-z0-9_-]+)/i },
  { ats: "recruitee", re: /^https?:\/\/([a-z0-9-]+)\.recruitee\.com(?:[/?#]|$)/i },
];

/** Path words that are part of the ATS site itself, not an employer's board. */
const NOT_A_BOARD = new Set(["embed", "jobs", "api", "j", "oneclick-ui", "www", "app", "careers"]);

export function boardFromUrl(url: string | null | undefined): { ats: AtsType; token: string } | null {
  if (!url) return null;
  for (const { ats, re } of PATTERNS) {
    const m = url.match(re);
    if (m && m[1] && !NOT_A_BOARD.has(m[1].toLowerCase())) return { ats, token: decodeURIComponent(m[1]).toLowerCase() };
  }
  return null;
}

/** True when the URL is on any employer ATS host, even one we can't map to a board (e.g. a Workable short link). */
export function isAtsHost(url: string): boolean {
  try {
    const h = new URL(url).hostname.toLowerCase();
    if (/(^|\.)oraclecloud\.com$/.test(h)) return /\/hcmUI\/CandidateExperience\//i.test(new URL(url).pathname); // Oracle Recruiting Cloud
    return /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|recruitee\.com|myworkdayjobs\.com|icims\.com|taleo\.net|successfactors\.(com|eu)|jobvite\.com|bamboohr\.com|zohorecruit\.(com|in)|keka\.com|darwinbox\.in|freshteam\.com|phenompeople\.com|eightfold\.ai|avature\.net|peoplestrong\.com|turbohire\.co)$/.test(h);
  } catch {
    return false;
  }
}
