import { companyKey } from "@/lib/jobs/text";
import { isEmployerLink, type LinkKind } from "./links";
import { readableText } from "./text";

/**
 * Scam & quality scoring (BUILD.md §9A.5). Deterministic red flags add weight; an employer-direct apply link is
 * the green flag. Clear cases are labelled here; the borderline band goes to `scam_judge` (Groq, free) when it's
 * available, else stays "suspicious". Reasons are fixed phrases (shown to users), never quotes from the post, so
 * no one's contact details leak through them (§9A.9).
 */
export const SCAM_REASONS = {
  fee: "Asks for a fee or deposit",
  task_or_investment: "Task, like-and-earn or investment scheme",
  asks_id_or_bank: "Asks for Aadhaar, PAN, bank details or an OTP",
  no_interview: "Promises a job without an interview, or a guaranteed job",
  free_email_brand: "Recruiter uses a personal email address for a big company",
  personal_contact_only: "Contact only through WhatsApp, Telegram or a personal number",
  unrealistic_pay: "Pay far above the market for this role",
  form_for_brand: "Big company, but applications go to a form",
  off_site_link_brand: "Big company, but the apply link isn't on its own site",
  unnamed_company: "The company isn't named",
} as const;
export type ScamFlag = keyof typeof SCAM_REASONS;

const WEIGHTS: Record<ScamFlag, number> = {
  fee: 0.6,
  task_or_investment: 0.6,
  asks_id_or_bank: 0.45,
  no_interview: 0.35,
  free_email_brand: 0.35,
  personal_contact_only: 0.25,
  unrealistic_pay: 0.3,
  form_for_brand: 0.2,
  off_site_link_brand: 0.25,
  unnamed_company: 0.15,
};
/** Flags that make a post a scam even with an official-looking link (fake careers pages exist). */
const HARD: ScamFlag[] = ["fee", "task_or_investment", "asks_id_or_bank"];

/** Brands most often impersonated in Indian job scams. Matched by company key. */
const BIG_BRANDS = [
  "tcs", "tataconsultancy", "infosys", "wipro", "hcl", "accenture", "cognizant", "capgemini", "amazon", "google", "microsoft",
  "flipkart", "deloitte", "ibm", "oracle", "techmahindra", "genpact", "ey", "ernstyoung", "kpmg", "pwc", "hdfc", "hdfcbank",
  "icici", "icicibank", "jio", "reliance", "airtel", "bhartiairtel", "paytm", "swiggy", "zomato", "byjus", "meta", "apple",
  "adobe", "salesforce", "intel", "qualcomm", "nvidia", "samsung", "dell", "hp", "cisco", "jpmorgan", "jpmorganchase",
  "goldmansachs", "morganstanley", "americanexpress", "walmart", "uber", "ola", "phonepe", "razorpay", "zoho", "mphasis",
  "ltimindtree", "lti", "mindtree", "hexaware", "persistent", "zensar", "sbi", "statebankofindia", "lic", "indigo", "airindia",
];
export const isBigBrand = (company: string | null | undefined) => {
  const k = companyKey(company);
  return k.length > 1 && BIG_BRANDS.includes(k);
};

const RE = {
  fee: /\b(registration|processing|security|joining|training|application|onboarding|verification|kit|document(ation)?)\s*(fee|fees|charges?|deposit|amount)\b|\brefundable\s+(deposit|amount|fee)|\bpay\b[^.\n]{0,40}(₹|rs\.?\s?|inr\s?|rupees\s?)\d|(₹|rs\.?\s?)\d[\d,]*\s*(fee|deposit|to (register|apply|join))/i,
  task: /like\s*(and|&)\s*(earn|subscribe)|\btask[- ]based\b|\bdaily tasks?\b[^.\n]{0,40}\b(earn|pay|income)|\bearn\s*(₹|rs\.?|inr)?\s*\d[\d,k]*\s*(\+\s*)?(per|\/|a|every)\s*(day|hour|task|week)|\binvest(ment)?\b[^.\n]{0,30}(₹|rs|returns?|profit)|\b(crypto|forex)\s*(trading|work|job)|youtube (likes|subscribers)|rate (products|hotels|movies)|\bdaily payment\b|\bearn (from|at) home\b|\bmake money online\b/i,
  idBank: /\b(aadhaar|aadhar|pan card|bank (details|account (number|details)|statement)|\botp\b|upi pin|atm pin|\bcvv\b)/i,
  noInterview: /\b(no interview|without (an )?interview|direct (joining|selection|offer)|instant (offer|joining|selection)|100\s?% (job|placement)|guaranteed (job|placement|selection)|job guarantee)\b/i,
  freeEmail: /[\w.+-]+@(gmail|yahoo|outlook|hotmail|rediffmail|ymail|proton(mail)?|aol)\.(com|in|co\.in)/i,
  personalContact: /\b(whatsapp|call|contact|message|dm|text)\b[^.\n]{0,40}(\+?\d[\d\s-]{9,}\d)|\b(dm|message) (me|us) (on|at)\b|\bwhatsapp (me|us|now)\b/i,
  unnamed: /^(unknown|confidential|not disclosed|an? (mnc|startup|company|reputed company)|mnc|startup|reputed company|top mnc|leading (mnc|company))$/i,
};

export type ScamInput = {
  text: string;
  company: string | null;
  employmentType?: string | null;
  /** Kinds of the apply links this job ended up with (after resolving). */
  linkKinds: LinkKind[];
  /** Yearly INR estimate of the top of the pay range, if known. */
  payInrYearMax?: number | null;
  /** Monthly INR stipend top, for internships. */
  stipendInrMonthMax?: number | null;
};

export type ScamResult = { score: number; flags: ScamFlag[]; employerLink: boolean };

export function scoreScam(input: ScamInput): ScamResult {
  const text = readableText(input.text);
  const flags: ScamFlag[] = [];
  const brand = isBigBrand(input.company);
  const employerLink = input.linkKinds.some(isEmployerLink);

  if (RE.fee.test(text)) flags.push("fee");
  if (RE.task.test(text)) flags.push("task_or_investment");
  if (RE.idBank.test(text)) flags.push("asks_id_or_bank");
  if (RE.noInterview.test(text)) flags.push("no_interview");
  if (brand && RE.freeEmail.test(text)) flags.push("free_email_brand");
  const onlyChat = input.linkKinds.length > 0 && input.linkKinds.every((k) => k === "whatsapp" || k === "telegram");
  if (!employerLink && (onlyChat || RE.personalContact.test(text))) flags.push("personal_contact_only");
  if ((input.stipendInrMonthMax ?? 0) > 150_000 || (input.employmentType === "intern" && (input.payInrYearMax ?? 0) > 2_400_000)) flags.push("unrealistic_pay");
  if (brand && !employerLink && input.linkKinds.includes("form")) flags.push("form_for_brand");
  if (brand && !employerLink && input.linkKinds.some((k) => k === "other")) flags.push("off_site_link_brand");
  if (!input.company?.trim() || RE.unnamed.test(input.company.trim())) flags.push("unnamed_company");

  const score = Math.min(1, flags.reduce((s, f) => s + WEIGHTS[f], 0));
  return { score: Math.round(score * 100) / 100, flags, employerLink };
}

export type Verification = "verified_official" | "unverified" | "suspicious" | "likely_scam";
/** Below this a job is fine; at or above LIKELY it's a scam; in between it's borderline (judge or "suspicious"). */
export const SCAM_BORDERLINE = 0.3;
export const SCAM_LIKELY = 0.6;

/** The label before any model looks at it. "borderline" means: ask scam_judge if possible. */
export function ruleLabel(r: ScamResult): Verification | "borderline" {
  if (r.score >= SCAM_LIKELY || (r.flags.some((f) => HARD.includes(f)) && r.score >= 0.45)) return "likely_scam";
  if (r.score >= SCAM_BORDERLINE) return r.employerLink && !r.flags.some((f) => HARD.includes(f)) ? "verified_official" : "borderline";
  return r.employerLink ? "verified_official" : "unverified";
}

export const reasonsFor = (flags: ScamFlag[]) => flags.map((f) => SCAM_REASONS[f]);
