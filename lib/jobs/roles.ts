/**
 * Role families: keeps a "Software Engineer" seeker's feed free of sales or finance jobs (DECISIONS.md D-013).
 * Non-tech families are checked first, so "Sales Engineer" counts as sales, not software.
 */
const FAMILIES: { family: string; re: RegExp; exclusive?: boolean }[] = [
  { family: "sales", re: /\b(sales|account executive|business development|bdr|sdr|account manager|partnerships?)\b/i, exclusive: true },
  { family: "marketing", re: /\b(marketing|seo|content|growth|brand|social media|communications|pr)\b/i, exclusive: true },
  { family: "hr", re: /\b(recruit\w*|talent|hr|human resources|people (?:ops|partner))\b/i, exclusive: true },
  { family: "finance", re: /\b(finance|financial|accountant|accounting|audit|tax|treasury|payroll|controller)\b/i, exclusive: true },
  { family: "legal", re: /\b(legal|counsel|lawyer|compliance|paralegal)\b/i, exclusive: true },
  { family: "support", re: /\b(support|customer success|customer service|customer experience|helpdesk|technical account)\b/i, exclusive: true },
  { family: "data", re: /\b(data|analyst|analytics|scientist|machine learning|ml|ai engineer|business intelligence|bi|statistic\w*)\b/i },
  { family: "design", re: /\b(design\w*|ux|ui|visual|illustrat\w*)\b/i },
  { family: "product", re: /\b(product manager|product owner|program manager|project manager|tpm)\b/i },
  { family: "operations", re: /\b(operations|supply chain|logistics|procurement)\b/i },
  {
    family: "software",
    re: /\b(engineer\w*|developer|sde|swe|programmer|software|back[- ]?end|front[- ]?end|full[- ]?stack|mobile|android|ios|web|devops|sre|site reliability|platform|infrastructure|qa|test\w*|sdet|automation|security|embedded|firmware|architect)\b/i,
  },
];

export function roleFamilies(title: string): Set<string> {
  const exclusive = FAMILIES.filter((f) => f.exclusive && f.re.test(title)).map((f) => f.family);
  if (exclusive.length) return new Set(exclusive);
  return new Set(FAMILIES.filter((f) => !f.exclusive && f.re.test(title)).map((f) => f.family));
}

/** True when the job title shares a family with any target title. Unknown target titles fall back to word overlap. */
export function titleFits(jobTitle: string, targetTitles: string[]): boolean {
  const job = roleFamilies(jobTitle);
  for (const t of targetTitles) {
    const target = roleFamilies(t);
    if (target.size === 0) {
      const words = t.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
      if (words.some((w) => jobTitle.toLowerCase().includes(w))) return true;
      continue;
    }
    for (const f of target) if (job.has(f)) return true;
  }
  return false;
}
