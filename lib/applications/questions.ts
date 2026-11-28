import { z } from "zod";

/**
 * Application questions (BUILD.md §12.1, §20):
 * - "sensitive": EEO, demographic, disability, veteran and legal-attestation questions. NEVER answered by AI.
 * - "standard": personal/legal facts answered ONLY from what the user typed in their standard answers.
 * - "open": everything else; AI may draft an answer from the vault.
 */
const SENSITIVE: RegExp[] = [
  /\b(eeo|equal (employment )?opportunit|diversity|demographic|self[- ]?identif)/i,
  /\b(gender|sex\b|pronoun|sexual orientation|transgender|lgbt)/i,
  /\b(race|racial|ethnic|ethnicity|caste|tribe|religio|nationality|national origin|citizenship status)/i,
  /\b(disabilit|handicap|impairment|medical condition|accommodation)/i,
  /\b(veteran|military service|armed forces|protected veteran)/i,
  /\b(age\b|date of birth|\bdob\b|how old|birth ?date)/i,
  /\b(marital|married|spouse|pregnan|children|family status)/i,
  /\b(criminal|convict|arrest|felony|background check consent)/i,
  /\b(i (hereby )?(certify|declare|attest|confirm|acknowledge|agree|consent)|signature|e-?sign|terms and conditions|privacy (policy|notice) consent)/i,
];

export type StandardKey = "notice_period" | "expected_pay" | "current_pay" | "work_authorization" | "relocation" | "earliest_start" | "links" | "location";

const STANDARD: [StandardKey, RegExp][] = [
  ["notice_period", /\bnotice period\b|\bhow soon can you join\b|\bjoining time\b/i],
  ["expected_pay", /\b(expected|desired|salary expectation|expected ctc|compensation expectation)/i],
  ["current_pay", /\b(current (ctc|salary|compensation|pay)|present salary)/i],
  ["work_authorization", /\b(work authori[sz]ation|authori[sz]ed to work|visa|sponsorship|right to work|work permit)/i],
  ["relocation", /\b(relocat|willing to move|open to moving)/i],
  ["earliest_start", /\b(start date|when can you start|earliest (date|start)|available to start)/i],
  ["links", /\b(linkedin|github|portfolio|website)\b/i],
  ["location", /\b(current (city|location)|where are you (based|located))\b/i],
];

export type QuestionKind = { kind: "sensitive" } | { kind: "standard"; key: StandardKey } | { kind: "open" };

export function classifyQuestion(q: string): QuestionKind {
  if (SENSITIVE.some((re) => re.test(q))) return { kind: "sensitive" };
  const std = STANDARD.find(([, re]) => re.test(q));
  return std ? { kind: "standard", key: std[0] } : { kind: "open" };
}

export const isSensitiveQuestion = (q: string) => classifyQuestion(q).kind === "sensitive";

export const SENSITIVE_MESSAGE =
  "Answer this one yourself on the form. We never fill in diversity, disability, veteran or legal questions.";

/** Standard answers the user types once (stored in vault_basics.application_defaults). User-entered only. */
export const applicationDefaultsSchema = z.object({
  notice_period: z.string().trim().max(200).default(""),
  expected_pay: z.string().trim().max(200).default(""),
  current_pay: z.string().trim().max(200).default(""),
  work_authorization: z.string().trim().max(300).default(""),
  relocation: z.string().trim().max(200).default(""),
  earliest_start: z.string().trim().max(200).default(""),
});
export type ApplicationDefaults = z.infer<typeof applicationDefaultsSchema>;

export const STANDARD_QUESTIONS: { key: Exclude<StandardKey, "links" | "location">; question: string; hint: string }[] = [
  { key: "notice_period", question: "What is your notice period?", hint: "e.g. Immediate joiner, or 30 days" },
  { key: "expected_pay", question: "What are your salary expectations?", hint: "e.g. 8–10 LPA, negotiable" },
  { key: "current_pay", question: "What is your current CTC?", hint: "e.g. Fresher, or 6 LPA" },
  { key: "work_authorization", question: "Are you authorised to work in this country?", hint: "e.g. Indian citizen, no sponsorship needed" },
  { key: "relocation", question: "Are you willing to relocate?", hint: "e.g. Yes, anywhere in India" },
  { key: "earliest_start", question: "When can you start?", hint: "e.g. June 2026, after graduation" },
];

export const OPEN_QUESTIONS = (company: string, title: string) => [
  `Why do you want to work at ${company}?`,
  `Why are you a good fit for the ${title} role?`,
  "Tell us about a project you're proud of.",
];
