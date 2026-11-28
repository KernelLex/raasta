import { classifyQuestion } from "@/lib/applications/questions";

/**
 * Finds the fields on an application form and what each one asks (BUILD.md §12.3 step 4): by autocomplete
 * hints, name/id, aria-label and label text. Sensitive questions (EEO, demographic, legal) are marked so the
 * filler never touches them.
 */
export type FieldKind =
  | "first_name"
  | "last_name"
  | "full_name"
  | "email"
  | "phone"
  | "location"
  | "linkedin"
  | "github"
  | "portfolio"
  | "current_company"
  | "current_title"
  | "resume"
  | "cover_letter"
  | "question"
  | "sensitive";

/** combobox: a custom dropdown (e.g. Greenhouse react-select). Listed for the user, never typed into. */
export type Control = "text" | "textarea" | "select" | "file" | "radio" | "checkbox" | "combobox";

export type ScannedField = {
  id: string;
  kind: FieldKind;
  label: string;
  control: Control;
  required: boolean;
  options: string[];
  value: string;
};

export const STANDARD_KINDS: FieldKind[] = ["first_name", "last_name", "full_name", "email", "phone", "location", "linkedin", "github", "portfolio", "current_company", "current_title"];

const SKIP_TYPES = new Set(["hidden", "submit", "button", "reset", "image", "password", "search", "range", "color"]);

const clean = (s: string) =>
  s
    .replace(/[*✱]/g, "")
    .replace(/\((required|optional)\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();

/** Text of an element without the text of any form controls inside it (e.g. a <select>'s options). */
function ownText(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll("input, select, textarea, option, button, script, style").forEach((n) => n.remove());
  return clean(copy.textContent ?? "");
}

/** Escapes a value for use inside a quoted attribute selector. */
export const esc = (s: string) => s.replace(/["\\]/g, "\\$&");

const controlsIn = (el: Element) => el.querySelectorAll("input:not([type=hidden]), select, textarea").length;

export function labelFor(el: HTMLElement): string {
  const doc = el.ownerDocument;
  const byIds = el.getAttribute("aria-labelledby");
  if (byIds) {
    const t = byIds
      .split(/\s+/)
      .map((id) => doc.getElementById(id))
      .filter(Boolean)
      .map((n) => ownText(n!))
      .join(" ");
    if (t) return t;
  }
  const aria = el.getAttribute("aria-label");
  if (aria?.trim()) return clean(aria);
  if (el.id) {
    const lab = doc.querySelector(`label[for="${esc(el.id)}"]`);
    if (lab && ownText(lab)) return ownText(lab);
  }
  // Radio/checkbox groups: the fieldset legend or the group's label.
  if (el instanceof HTMLInputElement && (el.type === "radio" || el.type === "checkbox")) {
    const legend = el.closest("fieldset")?.querySelector("legend");
    if (legend && ownText(legend)) return ownText(legend);
  }
  const wrap = el.closest("label");
  if (wrap && ownText(wrap) && controlsIn(wrap) === 1) return ownText(wrap);
  // Nearby label-like element in the closest container that holds only this field (Lever, Ashby).
  let node: Element | null = el.parentElement;
  for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
    const group = el instanceof HTMLInputElement && (el.type === "radio" || el.type === "checkbox") ? node.querySelectorAll(`input[name="${esc(el.name)}"]`).length : 1;
    if (controlsIn(node) > group) break;
    const lab = node.querySelector('label, legend, [class*="label" i], [class*="question" i] > :first-child');
    if (lab && !lab.contains(el) && ownText(lab)) return ownText(lab);
    if (lab && lab.contains(el) && ownText(lab)) return ownText(lab);
  }
  return clean(el.getAttribute("placeholder") ?? "") || clean(el.getAttribute("name") ?? "");
}

function controlOf(el: HTMLElement): Control | null {
  if (el instanceof HTMLTextAreaElement) return "textarea";
  if (el instanceof HTMLSelectElement) return "select";
  if (el instanceof HTMLInputElement) {
    const t = (el.getAttribute("type") ?? "text").toLowerCase();
    if (SKIP_TYPES.has(t)) return null;
    if (t === "file") return "file";
    if (t === "radio") return "radio";
    if (t === "checkbox") return "checkbox";
    if (el.getAttribute("role") === "combobox") return "combobox";
    return "text";
  }
  return null;
}

const AUTOCOMPLETE: Record<string, FieldKind> = {
  "given-name": "first_name",
  "family-name": "last_name",
  name: "full_name",
  email: "email",
  tel: "phone",
  "tel-national": "phone",
  organization: "current_company",
  "organization-title": "current_title",
  "address-level2": "location",
};

export function classifyField(el: HTMLElement, label: string, control: Control): FieldKind {
  const name = el.getAttribute("name") ?? "";
  const hint = [name, el.id, el.getAttribute("data-automation-id") ?? "", el.getAttribute("data-qa") ?? ""].join(" ");
  const all = `${hint} ${label}`;

  if (control === "file") return /cover/i.test(all) ? "cover_letter" : "resume";
  // Never fill: anything demographic/legal, and any checkbox (consent, attestations).
  if (classifyQuestion(label).kind === "sensitive" || /\beeo\b|gender|race|ethnic|veteran|disabilit/i.test(hint)) return "sensitive";
  if (control === "checkbox") return "question";

  if (control === "text") {
    const ac = (el.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/).pop() ?? "";
    if (AUTOCOMPLETE[ac]) return AUTOCOMPLETE[ac];
    const short = label.length <= 60;
    if (/first[\s_-]?name|given[\s_-]?name|\bfname\b/i.test(all)) return "first_name";
    if (/last[\s_-]?name|surname|family[\s_-]?name|\blname\b/i.test(all)) return "last_name";
    if (/^(full |legal |your )?name$/i.test(label) || /^(name|_systemfield_name)$/i.test(name)) return "full_name";
    if (/e-?mail/i.test(all) && short) return "email";
    if (/phone|mobile|\btel\b|contact number/i.test(all) && short) return "phone";
    if (/linked\s?in/i.test(all)) return "linkedin";
    if (/github/i.test(all)) return "github";
    if (/portfolio|website|personal site|urls\[(portfolio|other)\]/i.test(all) && short) return "portfolio";
    if (/current (company|employer)|^org$|^company$/i.test(name) || /^current (company|employer)$|^company$/i.test(label)) return "current_company";
    if (/current (job )?title|current role|^job title$|designation/i.test(label)) return "current_title";
    if (/\blocation\b|\bcity\b|where are you (based|located)|primary residence/i.test(all) && label.length <= 100 && !/relocat/i.test(label)) return "location";
  }
  return "question";
}

const valueOf = (el: HTMLElement, control: Control, doc: Document, name: string) => {
  if (control === "radio" || control === "checkbox") {
    const checked = doc.querySelector<HTMLInputElement>(`input[name="${esc(name)}"]:checked`);
    return checked ? labelFor(checked) || checked.value : "";
  }
  if (control === "file") return (el as HTMLInputElement).files?.[0]?.name ?? "";
  return (el as HTMLInputElement).value ?? "";
};

/** Scans the form and tags each field with data-raasta-field / data-raasta-kind. Never changes values. */
export function scanFields(doc: Document): ScannedField[] {
  const out: ScannedField[] = [];
  const groups = new Set<string>();
  let n = 0;
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>("input, select, textarea"))) {
    const control = controlOf(el);
    // Skip disabled fields and hidden helper inputs (but keep visually-hidden file inputs behind drop zones).
    if (!control || (el as HTMLInputElement).disabled || el.closest("[hidden]") || (control !== "file" && el.getAttribute("aria-hidden") === "true")) continue;
    const name = el.getAttribute("name") ?? "";
    if (control === "radio" || control === "checkbox") {
      if (name && groups.has(name)) continue;
      if (name) groups.add(name);
    }
    const id = `f${++n}`;
    const isGroup = (control === "radio" || control === "checkbox") && name;
    const members: HTMLElement[] = isGroup ? Array.from(doc.querySelectorAll<HTMLInputElement>(`input[name="${esc(name)}"]`)) : [el];
    const label = isGroup ? groupLabel(el as HTMLInputElement) : labelFor(el);
    const kind = classifyField(el, label, control);
    const options =
      control === "select"
        ? Array.from((el as HTMLSelectElement).options).filter((o) => o.value !== "").map((o) => clean(o.text))
        : isGroup
          ? members.map((m) => optionLabel(m as HTMLInputElement))
          : [];
    for (const m of members) {
      m.setAttribute("data-raasta-field", id);
      m.setAttribute("data-raasta-kind", kind);
    }
    const required = members.some((m) => (m as HTMLInputElement).required || m.getAttribute("aria-required") === "true") || /[*✱]/.test(rawLabel(el));
    out.push({ id, kind, label, control, required, options, value: valueOf(el, control, doc, name) });
  }
  return out;
}

function rawLabel(el: HTMLElement): string {
  const lab = el.id ? el.ownerDocument.querySelector(`label[for="${esc(el.id)}"]`) : el.closest("label");
  return lab?.textContent ?? "";
}

/** A radio/checkbox option's own label. */
function optionLabel(el: HTMLInputElement): string {
  if (el.id) {
    const lab = el.ownerDocument.querySelector(`label[for="${esc(el.id)}"]`);
    if (lab) return ownText(lab);
  }
  const wrap = el.closest("label");
  return wrap ? ownText(wrap) : el.value;
}

/** The question a radio/checkbox group asks: legend, or the label-like element above the group. */
function groupLabel(first: HTMLInputElement): string {
  const legend = first.closest("fieldset")?.querySelector("legend");
  if (legend && ownText(legend)) return ownText(legend);
  const name = first.name;
  let node: Element | null = first.parentElement;
  for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
    const members = node.querySelectorAll(`input[name="${esc(name)}"]`).length;
    if (controlsIn(node) > members) break;
    const lab = Array.from(node.querySelectorAll('label, legend, [class*="label" i], [id$="-label"]')).find((l) => !l.querySelector("input") && !l.closest("label")?.querySelector("input") && ownText(l) && !l.hasAttribute("for"));
    if (lab) return ownText(lab);
  }
  return first.getAttribute("aria-label") ?? name;
}
