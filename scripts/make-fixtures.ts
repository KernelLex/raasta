/**
 * Renders the synthetic Phase 1 fixtures from tests/fixtures/resumes/truth.ts.
 * Run: pnpm fixtures
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { vaultDraftSchema, formatPartialDate, type VaultDraft } from "../lib/vault/draft";
import { FIXTURES } from "../tests/fixtures/resumes/truth";

const OUT = path.resolve("tests/fixtures/resumes");

const range = (start: string, end: string, current = false) => {
  if (!start && !end && !current) return "";
  return `${formatPartialDate(start)} – ${current ? "Present" : formatPartialDate(end)}`;
};
const contactLine = (d: VaultDraft) =>
  [d.basics.email, d.basics.phone, d.basics.location, ...d.basics.links.map((l) => l.url)].filter(Boolean).join("  |  ");

// ── Tiny PDF layout engine ───────────────────────────────
type Fonts = { regular: PDFFont; bold: PDFFont };
class Column {
  y: number;
  constructor(
    private page: PDFPage,
    private fonts: Fonts,
    private x: number,
    private width: number,
    top: number,
  ) {
    this.y = top;
  }
  text(s: string, opts: { size?: number; bold?: boolean; indent?: number; gap?: number; color?: [number, number, number] } = {}) {
    const size = opts.size ?? 10;
    const font = opts.bold ? this.fonts.bold : this.fonts.regular;
    const indent = opts.indent ?? 0;
    this.y -= opts.gap ?? 0;
    const words = s.split(" ");
    let line = "";
    const flush = () => {
      this.page.drawText(line, { x: this.x + indent, y: this.y, size, font, color: rgb(...(opts.color ?? [0.1, 0.1, 0.1])) });
      this.y -= size * 1.35;
      line = "";
    };
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) > this.width - indent && line) {
        flush();
        line = w;
      } else line = next;
    }
    if (line) flush();
  }
  heading(s: string) {
    this.text(s.toUpperCase(), { size: 11, bold: true, gap: 10, color: [0.2, 0.3, 0.25] });
  }
  bullet(s: string) {
    this.text(`•  ${s}`, { indent: 8 });
  }
}

function experienceBlock(c: Column, d: VaultDraft) {
  if (!d.experiences.length) return;
  c.heading("Experience");
  for (const e of d.experiences) {
    c.text(`${e.title}, ${e.company}${e.location ? `, ${e.location}` : ""}`, { bold: true, gap: 4 });
    const meta = [e.employment_type, range(e.start, e.end, e.is_current)].filter(Boolean).join("  ·  ");
    if (meta) c.text(meta, { size: 9, color: [0.4, 0.4, 0.4] });
    e.bullets.forEach((b) => c.bullet(b.text));
  }
}
function projectBlock(c: Column, d: VaultDraft) {
  if (!d.projects.length) return;
  c.heading("Projects");
  for (const p of d.projects) {
    c.text(p.name, { bold: true, gap: 4 });
    const meta = [p.tech.join(", "), range(p.start, p.end)].filter(Boolean).join("  ·  ");
    if (meta) c.text(meta, { size: 9, color: [0.4, 0.4, 0.4] });
    p.bullets.forEach((b) => c.bullet(b.text));
  }
}
function educationBlock(c: Column, d: VaultDraft) {
  if (!d.education.length) return;
  c.heading("Education");
  for (const e of d.education) {
    c.text(e.institution, { bold: true, gap: 4 });
    c.text([`${e.degree} ${e.field}`.trim(), range(e.start, e.end), e.grade].filter(Boolean).join("  ·  "), { size: 9 });
  }
}
function listBlocks(c: Column, d: VaultDraft) {
  if (d.certifications.length) {
    c.heading("Certifications");
    d.certifications.forEach((x) => c.bullet([x.name, x.issuer, formatPartialDate(x.date)].filter(Boolean).join(", ")));
  }
  if (d.achievements.length) {
    c.heading("Achievements");
    d.achievements.forEach((x) => c.bullet(x.text));
  }
}

async function singleColumnPdf(d: VaultDraft) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const fonts = { regular: await pdf.embedFont(StandardFonts.Helvetica), bold: await pdf.embedFont(StandardFonts.HelveticaBold) };
  const c = new Column(page, fonts, 50, 495, 790);
  c.text(d.basics.full_name, { size: 20, bold: true });
  if (d.basics.headline) c.text(d.basics.headline, { size: 11, color: [0.35, 0.35, 0.35] });
  c.text(contactLine(d), { size: 9, gap: 2 });
  if (d.basics.summary) {
    c.heading("Summary");
    c.text(d.basics.summary);
  }
  if (d.experiences.length) experienceBlock(c, d);
  else educationBlock(c, d); // freshers: education first
  projectBlock(c, d);
  if (d.experiences.length) educationBlock(c, d);
  c.heading("Skills");
  c.text(d.skills.map((s) => s.name).join(", "));
  listBlocks(c, d);
  return pdf.save();
}

async function twoColumnPdf(d: VaultDraft) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const fonts = { regular: await pdf.embedFont(StandardFonts.Helvetica), bold: await pdf.embedFont(StandardFonts.HelveticaBold) };
  // Coloured sidebar: the "fancy design" that hiring systems struggle with.
  page.drawRectangle({ x: 0, y: 0, width: 190, height: 842, color: rgb(0.16, 0.22, 0.3) });
  const white: [number, number, number] = [1, 1, 1];
  const side = new Column(page, fonts, 22, 150, 790);
  side.text(d.basics.full_name, { size: 18, bold: true, color: white });
  side.text(d.basics.headline, { size: 10, color: white });
  side.text("CONTACT", { size: 10, bold: true, gap: 16, color: white });
  for (const v of [d.basics.email, d.basics.phone, d.basics.location]) side.text(v, { size: 8.5, color: white });
  side.text("SKILLS", { size: 10, bold: true, gap: 14, color: white });
  d.skills.forEach((s) => side.text(s.name, { size: 9, color: white }));
  side.text("EDUCATION", { size: 10, bold: true, gap: 14, color: white });
  for (const e of d.education) {
    side.text(e.institution, { size: 9, bold: true, color: white });
    side.text(`${e.degree}, ${e.field}`, { size: 8.5, color: white });
    side.text(range(e.start, e.end), { size: 8.5, color: white });
  }
  const main = new Column(page, fonts, 215, 340, 790);
  experienceBlock(main, d);
  projectBlock(main, d);
  return pdf.save();
}

async function docx(d: VaultDraft) {
  const p = (text: string, bold = false) => new Paragraph({ children: [new TextRun({ text, bold })] });
  const bullets = (items: { text: string }[]) => items.map((b) => new Paragraph({ text: b.text, bullet: { level: 0 } }));
  const skillCells = d.skills.map((s) => new TableCell({ children: [p(s.name)], width: { size: 1500, type: WidthType.DXA } }));
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ alignment: AlignmentType.LEFT, children: [new TextRun({ text: d.basics.full_name, bold: true, size: 36 })] }),
          p(contactLine(d)),
          new Paragraph({ text: "Experience", heading: HeadingLevel.HEADING_2 }),
          ...d.experiences.flatMap((e) => [
            p(`${e.title}, ${e.company}, ${e.location}`, true),
            ...(e.employment_type ? [p(e.employment_type)] : []),
            ...bullets(e.bullets),
          ]),
          new Paragraph({ text: "Education", heading: HeadingLevel.HEADING_2 }),
          ...d.education.flatMap((e) => [p(e.institution, true), p([`${e.degree} ${e.field}`, range(e.start, e.end), e.grade].join("  ·  "))]),
          new Paragraph({ text: "Skills", heading: HeadingLevel.HEADING_2 }),
          new Table({ rows: [new TableRow({ children: skillCells })] }),
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

async function main() {
  for (const f of FIXTURES) {
    const d = vaultDraftSchema.parse(f.truth);
    const bytes = f.kind === "docx" ? await docx(d) : f.layout === "two-column" ? await twoColumnPdf(d) : await singleColumnPdf(d);
    writeFileSync(path.join(OUT, f.file), bytes);
    console.log(`wrote ${f.file}`);
  }
}

void main();
