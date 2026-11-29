import { boardFromUrl, isAtsHost } from "@/lib/jobs/discover-boards";
import { classifyJobUrl, isBannedHost } from "@/lib/jobs/external-url";
import { companyKey } from "@/lib/jobs/text";

/**
 * Link handling for harvested posts (BUILD.md §9A.4 step 4): what kind of link is this, which ones are worth
 * following, and where an aggregator article's real apply link points.
 */
export type LinkKind =
  | "ats_job" // a specific job on an employer ATS (Greenhouse/Lever/Ashby job id we can read via the API)
  | "ats" // anywhere else on an employer ATS host
  | "employer_site" // the company's own site (host contains the company's name)
  | "aggregator" // a job blog or listing site that wraps the real link
  | "form" // Google/Microsoft/Typeform/... forms
  | "telegram"
  | "whatsapp"
  | "banned" // LinkedIn/Indeed/Naukri/Glassdoor/Wellfound: never fetched
  | "shortener" // needs resolving first
  | "social"
  | "other";

const SHORTENERS = /^(bit\.ly|tinyurl\.com|t\.co|goo\.gl|rb\.gy|cutt\.ly|shorturl\.at|is\.gd|ow\.ly|buff\.ly|tiny\.cc|surl\.li|t\.ly|shrtco\.de|v\.gd|rebrand\.ly|bl\.ink|s\.id|tinu\.be)$/i;
const FORMS = /(^|\.)(forms\.gle|typeform\.com|jotform\.com|tally\.so|forms\.office\.com|zfrmz\.com|forms\.zohopublic\.(com|in))$|^docs\.google\.com$/i;
const SOCIAL = /(^|\.)(instagram\.com|facebook\.com|fb\.me|x\.com|twitter\.com|youtube\.com|youtu\.be|linktr\.ee|threads\.net|discord\.gg|discord\.com)$/i;
const WHATSAPP = /(^|\.)(wa\.me|whatsapp\.com)$/i;
const TELEGRAM = /^(t\.me|telegram\.me|telegram\.dog)$/i;

/** Job blogs seen wrapping employer links in Indian job channels (WordPress, with feeds). Feed sources are added at runtime. */
export const JOB_BLOGS = ["freshersdunia.in", "offcampusjobs4u.com", "fresheroffcampus.com", "freshersnow.com", "freshersjobs24.com", "placementlelo.in", "jobsinternshipswale.com"];
/** Listing sites: their pages wrap jobs too, but they aren't blogs to follow as feeds. */
export const LISTING_SITES = [
  "freshersworld.com", "internshala.com", "unstop.com", "foundit.in", "shine.com", "timesjobs.com", "apna.co", "instahyre.com",
  "cutshort.io", "hirist.tech", "iimjobs.com", "jobsforher.com", "dare2compete.com", "careerjet.co.in", "simplyhired.co.in", "jooble.org",
];
export const KNOWN_AGGREGATORS = [...JOB_BLOGS, ...LISTING_SITES];

const TRACKING_PARAMS = /^(utm_[a-z]+|fbclid|gclid|igshid|ref|ref_src|source|si|mc_cid|mc_eid|_hsenc|_hsmi|trk|trackingid)$/i;

/** Lower-case host, no tracking parameters, no fragment, no trailing slash. null for anything that isn't http(s). */
export function canonicalUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  u.hash = "";
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
  for (const k of [...u.searchParams.keys()]) if (TRACKING_PARAMS.test(k)) u.searchParams.delete(k);
  if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.slice(0, -1);
  return u.toString();
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};
const hostMatches = (host: string, list: Iterable<string>) => [...list].some((d) => host === d || host.endsWith(`.${d}`));

/** Country second-level domains, so "acme.co.in" counts as one registrable domain. */
const SECOND_LEVEL = /^(co|com|net|org|ac|gov|firm|gen|ind|edu|res)$/;
/** TLDs scam sites favour; an employer's careers site is never judged "official" on these. */
const THROWAWAY_TLD = /\.(xyz|top|online|site|live|buzz|click|icu|cyou|monster|rest|shop|store|work|fit|loan|win|bid|info)$/i;
/** Lookalike patterns: "infosys-careers.com", "jobs-tcs.in", "hiring-amazon.com". */
const LOOKALIKE = /(^|-)(careers?|jobs?|hiring|recruit\w*|apply|hr|vacanc\w*|placements?|offer)(-|$)/;
/** Words too generic to identify a company on their own. */
const GENERIC_WORDS = new Set(["consulting", "consultancy", "systems", "global", "international", "digital", "solutions", "services", "technologies", "technology", "software", "labs", "group", "india", "private", "limited", "company", "the", "and", "bank", "foods", "health", "retail"]);

/** The registrable domain's main label: "usijobs.deloitte.com" → "deloitte", "careers.acme.co.in" → "acme". */
export function mainLabel(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  if (parts.length >= 3 && SECOND_LEVEL.test(parts[parts.length - 2]) && parts[parts.length - 1].length === 2) return parts[parts.length - 3];
  return parts.length >= 2 ? parts[parts.length - 2] : parts[0];
}

/**
 * Is this the company's own site? The registrable domain's main label must start with the company's name, one
 * of its distinctive words, or its initials ("careers.hcltech.com" for HCL Tech, "usijobs.deloitte.com" for
 * Deloitte Consulting, "tcs.com" for Tata Consultancy Services). Lookalikes ("infosys-careers.com") and
 * throwaway TLDs never count: scam sites use exactly those.
 */
export function hostLooksLikeEmployer(host: string, company: string | null | undefined): boolean {
  if (!company || THROWAWAY_TLD.test(host)) return false;
  const main = mainLabel(host);
  if (LOOKALIKE.test(main)) return false;
  const flat = main.replace(/-/g, "");
  const key = companyKey(company);
  const words = company.toLowerCase().replace(/&/g, " ").split(/[^a-z0-9]+/).filter(Boolean);
  const distinctive = words.filter((w) => w.length >= 4 && !GENERIC_WORDS.has(w));
  const initials = words.length >= 2 ? words.map((w) => w[0]).join("") : "";
  return (key.length >= 3 && flat.startsWith(key)) || distinctive.some((w) => flat.startsWith(w)) || (initials.length >= 3 && flat === initials);
}

export function classifyLink(url: string, ctx: { company?: string | null; aggregatorHosts?: Iterable<string> } = {}): LinkKind {
  const host = hostOf(url);
  if (!host) return "other";
  if (isBannedHost(host)) return "banned";
  if (TELEGRAM.test(host)) return "telegram";
  if (WHATSAPP.test(host)) return "whatsapp";
  if (SHORTENERS.test(host)) return "shortener";
  if (host === "docs.google.com" ? /\/forms\//.test(url) : FORMS.test(host)) return "form";
  if (SOCIAL.test(host)) return "social";
  if (classifyJobUrl(url).kind === "ats") return "ats_job";
  if (isAtsHost(url)) return "ats";
  if (hostMatches(host, [...KNOWN_AGGREGATORS, ...(ctx.aggregatorHosts ?? [])])) return "aggregator";
  if (hostLooksLikeEmployer(host, ctx.company)) return "employer_site";
  return "other";
}

/** Links worth following to find where a job really is (shorteners and unknown sites), at most a few per post. */
export const shouldResolve = (kind: LinkKind) => kind === "shortener" || kind === "other";

/** Employer-direct kinds: the apply link is the employer's own. */
export const isEmployerLink = (kind: LinkKind) => kind === "ats_job" || kind === "ats" || kind === "employer_site";

const TG_RESERVED = new Set(["s", "joinchat", "addstickers", "addemoji", "share", "proxy", "socks", "iv", "c", "addlist", "contact", "login", "setlanguage", "boost"]);

/** A public channel handle from a t.me link, or null (invites, bots, message links to private chats). */
export function telegramHandle(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!TELEGRAM.test(u.hostname)) return null;
  const first = u.pathname.split("/").filter(Boolean)[0] ?? "";
  if (first.startsWith("+") || TG_RESERVED.has(first.toLowerCase())) return null;
  if (!/^[a-z][a-z0-9_]{4,31}$/i.test(first)) return null;
  if (/bot$/i.test(first)) return null; // bots aren't channels
  return first.toLowerCase();
}

/** HTML attribute entities in URLs: &amp; and the numeric forms WordPress writes (&#038;, &#x26;). */
const decodeAttr = (s: string) =>
  s.replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n))).replace(/&amp;/g, "&");

/** Every href in an HTML fragment, resolved against the page. */
export function hrefs(html: string, base?: string): { url: string; text: string }[] {
  const out: { url: string; text: string }[] = [];
  for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decodeAttr(m[1]);
    try {
      out.push({ url: new URL(href, base).toString(), text: m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() });
    } catch {
      // not a url
    }
  }
  return out;
}

/**
 * The real apply link(s) on a job-blog article (§9A.4 step 4): employer ATS links first, then links whose anchor
 * says "apply" and that leave the blog, then links to the employer's own site. Never banned sites.
 */
export function outboundApplyLinks(html: string, pageUrl: string, company?: string | null): string[] {
  const pageHost = hostOf(pageUrl);
  const links = hrefs(html, pageUrl).filter((l) => {
    const h = hostOf(l.url);
    return h && h !== pageHost && !isBannedHost(h) && !TELEGRAM.test(h) && !WHATSAPP.test(h) && !SOCIAL.test(h);
  });
  const ats = links.filter((l) => isAtsHost(l.url) || boardFromUrl(l.url));
  const apply = links.filter((l) => /\bapply\b|apply (now|here|link)|click here to apply|official (link|website|notification)/i.test(l.text));
  const employer = links.filter((l) => hostLooksLikeEmployer(hostOf(l.url), company));
  const seen = new Set<string>();
  return [...ats, ...apply, ...employer].map((l) => l.url).filter((u) => (seen.has(u) ? false : (seen.add(u), true))).slice(0, 3);
}
