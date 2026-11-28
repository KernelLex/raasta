import { classifyQuestion, type StandardKey } from "@/lib/applications/questions";
import type { Profile } from "./contract";

/**
 * What goes into each form field before any AI (BUILD.md §12.1, §12.3). Shared by the extension's side panel
 * and /api/extension/answers. Personal/legal answers come only from what the user typed.
 */
export function standardAnswer(key: StandardKey, label: string, p: Profile): string {
  if (key === "links") {
    if (/linkedin/i.test(label)) return p.linkedin;
    if (/github/i.test(label)) return p.github;
    return p.portfolio || p.linkedin || p.github;
  }
  if (key === "location") return p.location;
  return p.defaults[key];
}

export type PlannedKind =
  | "first_name" | "last_name" | "full_name" | "email" | "phone" | "location" | "linkedin" | "github" | "portfolio"
  | "current_company" | "current_title" | "resume" | "cover_letter" | "question" | "sensitive";

export type Plan = { value: string; source: "profile" | "standard" | "open" | "sensitive" | "file" | "unknown" };

const FROM_PROFILE: Partial<Record<PlannedKind, (p: Profile) => string>> = {
  first_name: (p) => p.firstName,
  last_name: (p) => p.lastName,
  full_name: (p) => p.fullName,
  email: (p) => p.email,
  phone: (p) => p.phone,
  location: (p) => p.location,
  linkedin: (p) => p.linkedin,
  github: (p) => p.github,
  portfolio: (p) => p.portfolio,
  current_company: (p) => p.currentCompany,
  current_title: (p) => p.currentTitle,
};

/** The value Raasta proposes for one field. Open questions start empty until the user asks for drafts. */
export function planField(field: { kind: PlannedKind; label: string; control: string }, p: Profile): Plan {
  if (field.kind === "sensitive") return { value: "", source: "sensitive" };
  if (field.kind === "resume" || field.kind === "cover_letter") return { value: "", source: "file" };
  const fromProfile = FROM_PROFILE[field.kind];
  if (fromProfile) return { value: fromProfile(p), source: "profile" };
  // Checkboxes (consent) and custom dropdowns are always the user's to answer on the page.
  if (field.control === "checkbox" || field.control === "combobox") return { value: "", source: "unknown" };
  const q = classifyQuestion(field.label);
  if (q.kind === "sensitive") return { value: "", source: "sensitive" };
  if (q.kind === "standard") return { value: standardAnswer(q.key, field.label, p), source: "standard" };
  return { value: "", source: field.control === "text" || field.control === "textarea" ? "open" : "unknown" };
}
