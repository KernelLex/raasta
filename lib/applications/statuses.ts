/** Tracker columns (BUILD.md §12.2). The board shows six columns; the last three statuses share "Closed". */
export const STATUSES = ["saved", "preparing", "applied", "assessment", "interview", "offer", "rejected", "withdrawn", "ghosted"] as const;
export type Status = (typeof STATUSES)[number];
export const CLOSED: Status[] = ["rejected", "withdrawn", "ghosted"];
export const COLUMNS: { key: Status | "closed"; label: string }[] = [
  { key: "saved", label: "Saved" },
  { key: "preparing", label: "Preparing" },
  { key: "applied", label: "Applied" },
  { key: "assessment", label: "Assessment" },
  { key: "interview", label: "Interview" },
  { key: "offer", label: "Offer" },
  { key: "closed", label: "Closed" },
];
export const STATUS_LABEL: Record<Status, string> = {
  saved: "Saved", preparing: "Preparing", applied: "Applied", assessment: "Assessment", interview: "Interview", offer: "Offer",
  rejected: "Rejected", withdrawn: "Withdrawn", ghosted: "No reply",
};

/** Simple stats for the tracker header. */
export function trackerStats(apps: { status: Status; applied_at: string | null }[], now = Date.now()) {
  const sent = apps.filter((a) => a.status !== "saved" && a.status !== "preparing");
  const responded = sent.filter((a) => ["assessment", "interview", "offer", "rejected"].includes(a.status));
  return {
    appliedThisWeek: sent.filter((a) => a.applied_at && now - new Date(a.applied_at).getTime() < 7 * 86_400_000).length,
    responseRate: sent.length ? Math.round((100 * responded.length) / sent.length) : null,
    interviews: apps.filter((a) => a.status === "interview" || a.status === "offer").length,
    total: sent.length,
  };
}

/** Follow-ups due by the end of tomorrow (dashboard "Next steps"). */
export const followUpCutoff = (now = Date.now()) => new Date(now + 86_400_000).toISOString();
