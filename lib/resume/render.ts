import { renderToBuffer } from "@react-pdf/renderer";
import { AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, Packer, Paragraph, TabStopType, TextRun } from "docx";
import { PDFDocument } from "pdf-lib";
import { createElement } from "react";
import { extractText, getDocumentProxy } from "unpdf";
import { formatPartialDate } from "@/lib/vault/draft";
import { SECTION_HEADINGS, type ResumeDoc, type Section, type TemplateName } from "./schema";
import { ResumePdf } from "./templates";

/** PDF (real selectable text) via @react-pdf/renderer. BUILD.md §3, §10.2. */
export async function renderPdf(doc: ResumeDoc, template: TemplateName): Promise<Uint8Array> {
  const buf = await renderToBuffer(createElement(ResumePdf, { doc, template }) as Parameters<typeof renderToBuffer>[0]);
  return new Uint8Array(buf);
}

export async function pageCount(pdf: Uint8Array): Promise<number> {
  return (await PDFDocument.load(pdf)).getPageCount();
}

/** How full the last page is (0–1), estimated from the text's last baseline. Used to suggest adding a project. */
export async function lastPageFill(pdf: Uint8Array): Promise<number> {
  const proxy = await getDocumentProxy(new Uint8Array(pdf));
  const page = await proxy.getPage(proxy.numPages);
  const content = await page.getTextContent();
  const height = page.getViewport({ scale: 1 }).height;
  let lowest = height;
  for (const item of content.items) {
    if ("transform" in item) lowest = Math.min(lowest, item.transform[5] as number);
  }
  return Math.min(1, (height - lowest) / height);
}

/**
 * Self-test (BUILD.md §10.3 step 7): extract text from our own PDF and confirm every section heading
 * and the contact fields come back, headings in reading order.
 */
export async function selfTestPdf(pdf: Uint8Array, doc: ResumeDoc): Promise<{ ok: boolean; problems: string[] }> {
  const { text } = await extractText(await getDocumentProxy(new Uint8Array(pdf)), { mergePages: true });
  const flat = text.replace(/\s+/g, " ").toLowerCase();
  const problems: string[] = [];
  const present = doc.section_order.filter((s) => hasContent(doc, s));
  let cursor = 0;
  for (const s of present) {
    const at = flat.indexOf(SECTION_HEADINGS[s].toLowerCase(), cursor);
    if (at === -1) problems.push(`Heading "${SECTION_HEADINGS[s]}" missing or out of order`);
    else cursor = at + 1;
  }
  for (const v of [doc.basics.name, doc.basics.email, doc.basics.phone].filter(Boolean)) {
    if (!flat.includes(v!.toLowerCase().replace(/\s+/g, " "))) problems.push(`Contact detail "${v}" not readable`);
  }
  return { ok: problems.length === 0, problems };
}

export function hasContent(doc: ResumeDoc, s: Section): boolean {
  if (s === "summary") return Boolean(doc.summary);
  if (s === "skills") return doc.skills.length > 0;
  if (s === "experience") return doc.experience.length > 0;
  if (s === "projects") return doc.projects.length > 0;
  if (s === "education") return doc.education.length > 0;
  if (s === "certifications") return doc.certifications.length > 0;
  return doc.achievements.length > 0;
}

// ── DOCX (same content, same order) ─────────────────────
const dates = (start?: string, end?: string) => {
  const s = start ? formatPartialDate(start) : "";
  const e = end === "Present" ? "Present" : end ? formatPartialDate(end) : "";
  return s && e ? `${s} – ${e}` : s || e;
};

export async function renderDocx(doc: ResumeDoc, template: TemplateName): Promise<Uint8Array> {
  const font = template === "classic" ? "Times New Roman" : "Arial";
  const size = template === "compact" ? 18 : 20; // half-points
  const p = (children: (TextRun | ExternalHyperlink)[], opts: Partial<ConstructorParameters<typeof Paragraph>[0] & object> = {}) => new Paragraph({ children, spacing: { after: 40 }, ...opts });
  const run = (text: string, bold = false) => new TextRun({ text, bold, font, size });
  const heading = (s: Section) =>
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [new TextRun({ text: SECTION_HEADINGS[s], bold: true, font, size: size + 4, color: "111111" })],
      spacing: { before: 160, after: 60 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "444444", space: 1 } },
    });
  const titleRow = (left: string, right: string) =>
    new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: 9600 }], children: [run(left, true), new TextRun({ text: right ? `\t${right}` : "", font, size })], spacing: { before: 80, after: 20 } });
  const bullet = (text: string) => new Paragraph({ bullet: { level: 0 }, children: [run(text)], spacing: { after: 20 } });

  const children: Paragraph[] = [
    new Paragraph({ alignment: AlignmentType.LEFT, children: [new TextRun({ text: doc.basics.name, bold: true, font, size: size + 16 })] }),
  ];
  if (doc.basics.headline) children.push(p([run(doc.basics.headline)]));
  const contact = [doc.basics.email, doc.basics.phone, doc.basics.location].filter(Boolean).join("  |  ");
  children.push(
    p([
      run(contact),
      ...doc.basics.links.flatMap((l) => [run("  |  "), new ExternalHyperlink({ link: l.url.startsWith("http") ? l.url : `https://${l.url}`, children: [run(l.url.replace(/^https?:\/\/(www\.)?/, ""))] })]),
    ]),
  );

  for (const s of doc.section_order) {
    if (!hasContent(doc, s)) continue;
    children.push(heading(s));
    if (s === "summary") children.push(p([run(doc.summary!)]));
    if (s === "skills") for (const g of doc.skills) children.push(p([run(`${g.group}: `, true), run(g.items.join(", "))]));
    if (s === "experience")
      for (const e of doc.experience) {
        children.push(titleRow(`${e.title}, ${e.company}`, dates(e.start, e.end)));
        if (e.location) children.push(p([run(e.location)]));
        for (const b of e.bullets) children.push(bullet(b.text));
      }
    if (s === "projects")
      for (const pr of doc.projects) {
        children.push(titleRow(pr.name, pr.link?.replace(/^https?:\/\//, "") ?? ""));
        if (pr.tech.length) children.push(p([run(pr.tech.join(", "))]));
        for (const b of pr.bullets) children.push(bullet(b.text));
      }
    if (s === "education")
      for (const e of doc.education) {
        children.push(titleRow(e.institution, dates(e.start, e.end)));
        const line = [[e.degree, e.field].filter(Boolean).join(", "), e.grade].filter(Boolean).join(" · ");
        if (line) children.push(p([run(line)]));
      }
    if (s === "certifications") for (const c of doc.certifications) children.push(bullet([c.name, c.issuer, c.date ? formatPartialDate(c.date) : ""].filter(Boolean).join(", ")));
    if (s === "achievements") for (const a of doc.achievements) children.push(bullet(a.text));
  }

  const document = new Document({
    creator: "Raasta",
    title: `${doc.basics.name} - Resume`,
    sections: [{ properties: { page: { margin: { top: 720, bottom: 720, left: 780, right: 780 } } }, children }],
  });
  return new Uint8Array(await Packer.toBuffer(document));
}
