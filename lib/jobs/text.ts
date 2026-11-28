import { createHash } from "node:crypto";

/** Decodes the few HTML entities job APIs use, then strips tags into readable plain text. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  const decoded = html
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&");
  return decoded
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\s*\/?>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

export const normKey = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Company key ignoring legal/filler words. Mirrors SQL public.company_key() (migration ...0012). */
const COMPANY_FILLER =
  /\b(private|limited|pvt|ltd|inc|incorporated|llc|llp|corp|corporation|co|company|technologies|technology|tech|software|labs|solutions|services|india|global|group|holdings|plc|gmbh)\b/g;
export const companyKey = (name: string | null | undefined) => (name ?? "").toLowerCase().replace(COMPANY_FILLER, "").replace(/[^a-z0-9]/g, "");

/** BUILD.md §9.3: dedupe_key = sha1(norm(company) + norm(title) + norm(city | remote)). */
export function dedupeKey(company: string, title: string, cityOrRemote: string) {
  return createHash("sha1").update(`${companyKey(company)}|${normKey(title)}|${normKey(cityOrRemote)}`).digest("hex");
}

export type Seniority = "intern" | "entry" | "mid" | "senior" | "lead";
export const SENIORITY_LADDER: Seniority[] = ["intern", "entry", "mid", "senior", "lead"];

/** Seniority from a job title. null when the title doesn't say. */
export function seniorityFromTitle(title: string): Seniority | null {
  const t = title.toLowerCase();
  if (/\bintern(ship)?\b|\btrainee\b|\bapprentice\b/.test(t)) return "intern";
  // "Product Manager" or "Account Manager" are role names, not seniority; people-manager titles are.
  if (/\b(staff|principal|distinguished|head|director|vp|vice president|chief|architect)\b|\b(engineering|senior|general|group|delivery|regional) manager\b|\bmanager,|\blead\b/.test(t)) return "lead";
  if (/\b(senior|sr\.?)\b|\b(iii|iv|3|4)\b/.test(t)) return "senior";
  if (/\b(junior|jr\.?|associate|graduate|grad|fresher|entry[- ]level|new grad)\b|\b(i|1)\b$/.test(t)) return "entry";
  if (/\b(ii|2)\b/.test(t)) return "mid";
  return null;
}

export type EmploymentType = "full_time" | "intern" | "contract" | "part_time";

export function employmentFrom(raw: string | null | undefined, title: string): EmploymentType | null {
  const t = `${raw ?? ""} ${title}`.toLowerCase();
  if (/\bintern(ship)?\b/.test(t)) return "intern";
  if (/contract|temporary|freelance|fixed[- ]term/.test(t)) return "contract";
  if (/part[- ]?time/.test(t)) return "part_time";
  if (/full[- ]?time|permanent|fulltime/.test(t)) return "full_time";
  return null;
}

/** "olaelectric" → "Olaelectric", trims board-name noise like "Job Board" or "Careers". */
export function cleanCompanyName(name: string): string {
  const n = name
    .replace(/\b(job board|careers|jobs)\b/gi, "")
    .replace(/\b(software )?(private limited|pvt\.? ltd\.?|limited|ltd\.?|inc\.?|llc)\s*$/i, "")
    .replace(/[\s,]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return n && n === n.toLowerCase() ? n.charAt(0).toUpperCase() + n.slice(1) : n;
}
