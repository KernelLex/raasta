import type { VaultDraft } from "./draft";

/**
 * Deterministic missing-info rules (BUILD.md §11.3). No AI: the messages are fixed and specific.
 * `ref` is index-based (stable for comparing fixtures); `path` uses item ids when they exist (for "fix now" links).
 */
export type Severity = "high" | "medium" | "low";
export type MissingCode =
  | "missing_email"
  | "missing_phone"
  | "missing_location"
  | "missing_profile_link"
  | "role_missing_title"
  | "role_missing_dates"
  | "role_few_bullets"
  | "project_few_bullets"
  | "no_numbers_in_bullets"
  | "education_missing_dates"
  | "no_skills"
  | "project_missing_tech_or_link";

export type MissingItem = {
  code: MissingCode;
  ref: string;
  path: string;
  anchor: string;
  message: string;
  severity: Severity;
};

export type MissingReport = { items: MissingItem[]; checks: number; percent: number };

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
const PROFILE_HOSTS = /linkedin\.com|github\.com|gitlab\.com|behance\.net|dribbble\.com|kaggle\.com/i;

export function checkMissingInfo(d: VaultDraft): MissingReport {
  const items: MissingItem[] = [];
  let checks = 0;
  const check = (failed: boolean, item: Omit<MissingItem, "anchor"> & { anchor?: string }) => {
    checks++;
    if (failed) items.push({ anchor: item.anchor ?? "basics", ...item });
  };

  check(!d.basics.email, { code: "missing_email", ref: "basics", path: "basics.email", message: "Add your email address.", severity: "high" });
  check(!d.basics.phone, { code: "missing_phone", ref: "basics", path: "basics.phone", message: "Add a phone number recruiters can reach.", severity: "high" });
  check(!d.basics.location, { code: "missing_location", ref: "basics", path: "basics.location", message: "Add your city, so location filters work.", severity: "high" });

  const hasProfile = d.basics.links.some((l) => PROFILE_HOSTS.test(l.url) || /portfolio|website/i.test(l.label));
  check(!hasProfile, {
    code: "missing_profile_link",
    ref: "basics",
    path: "basics.links",
    message: "Add a LinkedIn, GitHub or portfolio link.",
    severity: "medium",
  });

  d.experiences.forEach((e, i) => {
    const key = e.id ?? String(i);
    const name = e.company || `Role ${i + 1}`;
    const anchor = `experience-${key}`;
    check(!e.title, { code: "role_missing_title", ref: `experiences[${i}]`, path: `experiences.${key}.title`, anchor, message: `Add your job title at ${name}.`, severity: "high" });
    check(!e.start || (!e.end && !e.is_current), {
      code: "role_missing_dates",
      ref: `experiences[${i}]`,
      path: `experiences.${key}.${!e.start ? "start_date" : "end_date"}`,
      anchor,
      message: !e.start ? `Add when you started at ${name}.` : `Add when you left ${name}, or mark it as current.`,
      severity: "high",
    });
    check(e.bullets.length < 2, {
      code: "role_few_bullets",
      ref: `experiences[${i}]`,
      path: `experiences.${key}.bullets`,
      anchor,
      message: `Add at least two points about your work at ${name}.`,
      severity: "medium",
    });
  });

  d.projects.forEach((p, i) => {
    const key = p.id ?? String(i);
    const anchor = `project-${key}`;
    check(p.bullets.length < 2, {
      code: "project_few_bullets",
      ref: `projects[${i}]`,
      path: `projects.${key}.bullets`,
      anchor,
      message: `Add at least two points about ${p.name || "this project"}.`,
      severity: "medium",
    });
    check(p.tech.length === 0 && !p.url && !p.repo_url, {
      code: "project_missing_tech_or_link",
      ref: `projects[${i}]`,
      path: `projects.${key}.tech`,
      anchor,
      message: `Add the tech you used or a link for ${p.name || "this project"}.`,
      severity: "low",
    });
  });

  const bullets = [...d.experiences, ...d.projects].flatMap((x) => x.bullets);
  if (bullets.length > 0) {
    check(!bullets.some((b) => /\d/.test(b.text)), {
      code: "no_numbers_in_bullets",
      ref: "bullets",
      path: "bullets.metrics",
      anchor: d.experiences.length ? "experience" : "projects",
      message: "None of your points has a number. Add one where you have a real figure (users, %, time saved).",
      severity: "medium",
    });
  }

  d.education.forEach((e, i) => {
    const key = e.id ?? String(i);
    check(!e.start && !e.end, {
      code: "education_missing_dates",
      ref: `education[${i}]`,
      path: `education.${key}.end_date`,
      anchor: `education-${key}`,
      message: `Add the years for ${e.institution || "this course"}.`,
      severity: "low",
    });
  });

  check(d.skills.length === 0, { code: "no_skills", ref: "skills", path: "skills", anchor: "skills", message: "Add your skills.", severity: "high" });

  items.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const percent = checks === 0 ? 0 : Math.round((100 * (checks - items.length)) / checks);
  return { items, checks, percent };
}
