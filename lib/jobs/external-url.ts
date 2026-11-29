/**
 * What kind of job link is this? (BUILD.md §9.6, §20)
 * Banned sites are never fetched: the user pastes the text instead.
 */
const BANNED = /(^|\.)(linkedin\.com|lnkd\.in|indeed\.(com|co\.in|co\.uk)|naukri\.com|glassdoor\.(com|co\.in|co\.uk)|wellfound\.com|angel\.co)$/i;

/** Sites Raasta never fetches (BUILD.md §20, D-006). The one rule for user-added jobs and the harvester. lnkd.in is LinkedIn's shortener. */
export const isBannedHost = (hostname: string) => BANNED.test(hostname);

export type JobUrlKind =
  | { kind: "invalid" }
  | { kind: "banned" }
  | { kind: "ats"; ats: "greenhouse" | "lever" | "ashby"; token: string; jobId: string }
  | { kind: "web" };

export function classifyJobUrl(raw: string): JobUrlKind {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { kind: "invalid" };
  }
  if (!/^https?:$/.test(url.protocol)) return { kind: "invalid" };
  if (isBannedHost(url.hostname)) return { kind: "banned" };

  const path = url.pathname.split("/").filter(Boolean);
  if (/^(boards|job-boards)(\.eu)?\.greenhouse\.io$/i.test(url.hostname)) {
    const gh = url.searchParams.get("gh_jid");
    // Embedded application form used inside company careers pages: /embed/job_app?for={board}&token={job id}
    const forBoard = url.searchParams.get("for");
    const embedId = url.searchParams.get("token");
    if (path[0] === "embed" && forBoard && embedId && /^\d+$/.test(embedId)) return { kind: "ats", ats: "greenhouse", token: forBoard, jobId: embedId };
    if (path[0] && path[1] === "jobs" && /^\d+$/.test(path[2] ?? "")) return { kind: "ats", ats: "greenhouse", token: path[0], jobId: path[2] };
    if (path[0] && gh && /^\d+$/.test(gh)) return { kind: "ats", ats: "greenhouse", token: path[0], jobId: gh };
  }
  if (/^jobs(\.eu)?\.lever\.co$/i.test(url.hostname) && path[0] && /^[0-9a-f-]{36}$/i.test(path[1] ?? "")) {
    return { kind: "ats", ats: "lever", token: path[0], jobId: path[1] };
  }
  if (/^jobs\.ashbyhq\.com$/i.test(url.hostname) && path[0] && /^[0-9a-f-]{36}$/i.test(path[1] ?? "")) {
    return { kind: "ats", ats: "ashby", token: decodeURIComponent(path[0]), jobId: path[1] };
  }
  return { kind: "web" };
}
