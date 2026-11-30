import { z } from "zod";
import rules from "@/data/country_rules.json";
import { parseNumberText } from "@/lib/format/number";

type CountryRule = { name: string; currency: string; salaryStyle: "lpa" | "annual"; cities: string[] };
export const COUNTRY_RULES = (rules as { countries: Record<string, CountryRule> }).countries;
export const COUNTRY_CODES = Object.keys(COUNTRY_RULES);
export const CURRENCIES = [...new Set(Object.values(COUNTRY_RULES).map((c) => c.currency))];

export const SENIORITY = ["intern", "entry", "mid", "senior", "lead"] as const;
export const SENIORITY_LABEL: Record<(typeof SENIORITY)[number], string> = {
  intern: "Intern",
  entry: "Entry level / fresher",
  mid: "Mid level",
  senior: "Senior",
  lead: "Lead / manager",
};
export const EMPLOYMENT_TYPES = ["full_time", "intern", "contract", "part_time"] as const;
export const EMPLOYMENT_LABEL: Record<(typeof EMPLOYMENT_TYPES)[number], string> = {
  full_time: "Full-time",
  intern: "Internship",
  contract: "Contract",
  part_time: "Part-time",
};
export const REMOTE = ["onsite", "hybrid", "remote"] as const;

/** An optional number in a range, with a message people can act on. Text input is read with parseNumberText rules. */
const optionalNumber = (min: number, max: number, whole = false) => {
  const message = `Enter a ${whole ? "whole number" : "number"} from ${min} to ${max}`;
  const base = z.number({ error: message });
  return z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? null : typeof v === "string" ? parseNumberText(v) : v),
    (whole ? base.int(message) : base).min(min, message).max(max, message).nullable(),
  );
};

/** Job preferences (BUILD.md §7 preferences table). Country is a parameter everywhere; India is just the default. */
export const preferencesSchema = z.object({
  countries: z.array(z.enum(COUNTRY_CODES as [string, ...string[]])).min(1, "Pick at least one country").max(5),
  cities: z.array(z.string().trim().min(1).max(60)).max(10),
  remote_pref: z.array(z.enum(REMOTE)).min(1, "Pick at least one"),
  target_titles: z.array(z.string().trim().min(2).max(80)).min(1, "Add at least one role").max(5),
  seniority: z.enum(SENIORITY).nullable(),
  years_experience: optionalNumber(0, 50),
  salary_min: optionalNumber(0, 1e9),
  salary_currency: z.enum(CURRENCIES as [string, ...string[]]),
  open_to_relocate: z.boolean(),
  needs_visa_sponsorship: z.boolean(),
  notice_period_days: optionalNumber(0, 365, true),
  employment_types: z.array(z.enum(EMPLOYMENT_TYPES)).min(1, "Pick at least one"),
  industries: z.array(z.string().trim().min(1).max(60)).max(10),
  graduation_year: optionalNumber(1980, 2040, true),
  degree: z.string().trim().max(80),
  branch: z.string().trim().max(80),
  cgpa: optionalNumber(0, 10),
});

export type Preferences = z.infer<typeof preferencesSchema>;

export const defaultPreferences = (): Preferences => ({
  countries: ["IN"],
  cities: [],
  remote_pref: ["onsite", "hybrid", "remote"],
  target_titles: [],
  seniority: null,
  years_experience: null,
  salary_min: null,
  salary_currency: "INR",
  open_to_relocate: false,
  needs_visa_sponsorship: false,
  notice_period_days: null,
  employment_types: ["full_time"],
  industries: [],
  graduation_year: null,
  degree: "",
  branch: "",
  cgpa: null,
});

/** ₹12,00,000 → "12 LPA"; other currencies → "USD 120,000 a year". */
export function formatSalary(amount: number, currency: string): string {
  if (currency === "INR") {
    const lakhs = amount / 100_000;
    return `${Number.isInteger(lakhs) ? lakhs : lakhs.toFixed(1)} LPA`;
  }
  return `${currency} ${Math.round(amount).toLocaleString("en-US")} a year`;
}
