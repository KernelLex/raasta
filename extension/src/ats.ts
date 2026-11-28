/**
 * Where the extension works (BUILD.md §12.3). Supported: Greenhouse, Lever, Ashby (6a) and Workday behind a
 * flag (6b). It does NOTHING on job boards we never touch (LinkedIn, Indeed, Naukri, Glassdoor, Wellfound).
 */
export type Ats = "greenhouse" | "lever" | "ashby" | "workday";

export const BLOCKED_HOST = /(^|\.)(linkedin\.com|indeed\.[a-z.]+|naukri\.com|glassdoor\.[a-z.]+|wellfound\.com|angel\.co)$/i;

export const BLOCKED_MATCHES = [
  "*://*.linkedin.com/*",
  "*://*.indeed.com/*",
  "*://*.indeed.co.in/*",
  "*://*.naukri.com/*",
  "*://*.glassdoor.com/*",
  "*://*.glassdoor.co.in/*",
  "*://*.wellfound.com/*",
];

export const ATS_MATCHES = ["https://*.greenhouse.io/*", "https://jobs.lever.co/*", "https://jobs.eu.lever.co/*", "https://jobs.ashbyhq.com/*"];
export const WORKDAY_MATCHES = ["https://*.myworkdayjobs.com/*"];

export function detectAts(href: string, workday: boolean): Ats | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || BLOCKED_HOST.test(host)) return null;
  if (host === "greenhouse.io" || host.endsWith(".greenhouse.io")) return "greenhouse";
  if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") return "lever";
  if (host === "jobs.ashbyhq.com") return "ashby";
  if (workday && host.endsWith(".myworkdayjobs.com")) return "workday";
  return null;
}

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

/** The job on the page (title, company, description) for matching it to a Raasta job. Read-only. */
export function readJob(doc: Document, ats: Ats): { title: string; company: string; text: string } {
  const pageTitle = doc.title.replace(/\s+/g, " ").trim();
  let title = "";
  let company = "";
  let body: Element | null = null;

  if (ats === "greenhouse") {
    title = text(doc.querySelector(".job__title h1, h1.app-title, h1.section-header, h1"));
    // "Job Application for {title} at {company}"
    company = pageTitle.match(/ at (.+)$/)?.[1] ?? text(doc.querySelector(".company-name")).replace(/^at\s+/i, "");
    body = doc.querySelector(".job__description, #content, .job-post");
  } else if (ats === "lever") {
    title = text(doc.querySelector(".posting-headline h2, h2"));
    company = pageTitle.split(" - ")[0] ?? "";
    body = doc.querySelector('[data-qa="job-description"], .section-wrapper.page-full-width, .content');
  } else if (ats === "ashby") {
    title = text(doc.querySelector("h1"));
    company = pageTitle.split(" @ ")[1] ?? "";
    body = doc.querySelector('[class*="descriptionText"], #overview, main');
  } else {
    title = text(doc.querySelector('[data-automation-id="jobPostingHeader"], h2, h1'));
    company = pageTitle.split(/[|–-]/).pop()?.trim() ?? "";
    body = doc.querySelector('[data-automation-id="jobPostingDescription"], main');
  }
  return { title: title.slice(0, 300), company: company.trim().slice(0, 200), text: text(body ?? doc.body).slice(0, 30_000) };
}
