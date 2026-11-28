import { esc } from "./fields";

/**
 * Fills the fields the user reviewed in the side panel (BUILD.md §12.3 step 4).
 * - Sets values the way a person typing would (native setter + input/change/blur events) so React forms see them.
 * - Attaches the resume PDF through DataTransfer.
 * - NEVER clicks, submits or requests submit. Never touches sensitive questions or checkboxes.
 * - Keeps anything the user already typed unless they asked to replace it.
 */
export type FillValue = { id: string; value: string };
export type AttachResult = "attached" | "no_input" | "unsupported" | "none";
export type FillResult = { filled: string[]; skipped: { id: string; reason: string }[]; resume: AttachResult; coverLetter: AttachResult };

function fire(el: Element, type: string) {
  const win = el.ownerDocument.defaultView!;
  el.dispatchEvent(new win.Event(type, { bubbles: true }));
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const win = el.ownerDocument.defaultView!;
  const proto = el instanceof win.HTMLTextAreaElement ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  fire(el, "input");
  fire(el, "change");
  fire(el, "blur");
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** "Yes, anywhere in India" picks the option "Yes"; exact matches win. */
export function pickOption(options: string[], answer: string): number {
  const a = norm(answer);
  if (!a) return -1;
  const exact = options.findIndex((o) => norm(o) === a);
  if (exact >= 0) return exact;
  return options.findIndex((o) => norm(o) && (a.startsWith(`${norm(o)} `) || a === norm(o)));
}

export function fillFields(doc: Document, values: FillValue[], opts: { overwrite?: boolean; resume?: File | null; coverLetter?: File | null } = {}): FillResult {
  const result: FillResult = { filled: [], skipped: [], resume: "none", coverLetter: "none" };

  for (const { id, value } of values) {
    const els = Array.from(doc.querySelectorAll<HTMLElement>(`[data-raasta-field="${esc(id)}"]`));
    const el = els[0];
    if (!el) {
      result.skipped.push({ id, reason: "not_found" });
      continue;
    }
    const kind = el.getAttribute("data-raasta-kind");
    if (kind === "sensitive") {
      result.skipped.push({ id, reason: "sensitive" });
      continue;
    }
    if (!value.trim()) {
      result.skipped.push({ id, reason: "empty" });
      continue;
    }

    if (el.tagName === "SELECT") {
      const sel = el as HTMLSelectElement;
      const opts2 = Array.from(sel.options).filter((o) => o.value !== "");
      const i = pickOption(opts2.map((o) => o.text), value);
      if (i < 0) {
        result.skipped.push({ id, reason: "no_matching_option" });
        continue;
      }
      if (sel.value && !opts.overwrite) {
        result.skipped.push({ id, reason: "already_filled" });
        continue;
      }
      sel.value = opts2[i]!.value;
      fire(sel, "input");
      fire(sel, "change");
      result.filled.push(id);
      continue;
    }

    const input = el as HTMLInputElement;
    const type = (input.getAttribute("type") ?? "text").toLowerCase();
    if (type === "checkbox" || type === "file") {
      result.skipped.push({ id, reason: type });
      continue;
    }
    if (type === "radio") {
      const radios = els as HTMLInputElement[];
      if (radios.some((r) => r.checked) && !opts.overwrite) {
        result.skipped.push({ id, reason: "already_filled" });
        continue;
      }
      const labels = radios.map((r) => (r.id ? doc.querySelector(`label[for="${esc(r.id)}"]`)?.textContent : r.closest("label")?.textContent) ?? r.value);
      const i = pickOption(labels, value);
      if (i < 0) {
        result.skipped.push({ id, reason: "no_matching_option" });
        continue;
      }
      // Selecting a radio is setting a value, not submitting anything.
      const radio = radios[i]!;
      radio.checked = true;
      fire(radio, "input");
      fire(radio, "change");
      result.filled.push(id);
      continue;
    }

    if (input.value.trim() && !opts.overwrite) {
      result.skipped.push({ id, reason: "already_filled" });
      continue;
    }
    setNativeValue(input, value);
    result.filled.push(id);
  }

  if (opts.resume) result.resume = attachFile(doc, "resume", opts.resume);
  if (opts.coverLetter) result.coverLetter = attachFile(doc, "cover_letter", opts.coverLetter);
  return result;
}

/** Resume / cover letter upload: File → DataTransfer → input.files → change/input events. */
export function attachFile(doc: Document, kind: "resume" | "cover_letter", file: File): AttachResult {
  const input = doc.querySelector<HTMLInputElement>(`input[type="file"][data-raasta-kind="${kind}"]`);
  if (!input) return "no_input";
  const win = doc.defaultView!;
  if (typeof win.DataTransfer === "undefined") return "unsupported";
  const dt = new win.DataTransfer();
  dt.items.add(file);
  input.files = dt.files;
  fire(input, "input");
  fire(input, "change");
  return "attached";
}
