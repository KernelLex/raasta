/**
 * Shared Word building blocks for the CS3995 report and logbook (docx-js).
 * Formatting follows the department guidelines: A4, Times New Roman 12 pt body, 14–16 pt headings,
 * 1.5 line spacing, 1-inch margins, justified text, numbered captions, page numbers bottom right.
 */
const fs = require("fs");
const path = require("path");
const {
  AlignmentType, BorderStyle, Footer, Header, HeadingLevel, ImageRun, LevelFormat, PageNumber, Paragraph,
  ShadingType, Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType,
} = require("docx");

const FONT = "Times New Roman";
const CONTENT_DXA = 9026; // A4 width minus two 1-inch margins

const styles = {
  default: {
    document: { run: { font: FONT, size: 24 }, paragraph: { spacing: { line: 360, after: 120 } } },
  },
  paragraphStyles: [
    { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 32, bold: true }, paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 0, after: 360, line: 360 }, keepNext: true, outlineLevel: 0 } },
    { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 28, bold: true }, paragraph: { spacing: { before: 240, after: 120, line: 360 }, keepNext: true, outlineLevel: 1 } },
    { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 24, bold: true }, paragraph: { spacing: { before: 180, after: 80, line: 360 }, keepNext: true, outlineLevel: 2 } },
  ],
};

const numbering = {
  config: [
    { reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] },
    { reference: "numbers", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 300 } } } }] },
  ],
};

/** Inline markup: **bold**, *italic*, `code`, and citations [[key]] or [[key1,key2]] (numbered by first use). */
function runs(text, refs, base = {}) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[\[[^\]]+\]\])/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), ...base }));
    const t = m[0];
    if (t.startsWith("**")) out.push(new TextRun({ text: t.slice(2, -2), bold: true, ...base }));
    else if (t.startsWith("[[")) out.push(new TextRun({ text: refs.cite(t.slice(2, -2).split(",").map((s) => s.trim())), ...base }));
    else if (t.startsWith("`")) out.push(new TextRun({ text: t.slice(1, -1), font: "Courier New", size: base.size ? base.size - 2 : 21, ...base, ...(base.font ? {} : { font: "Courier New" }) }));
    else out.push(new TextRun({ text: t.slice(1, -1), italics: true, ...base }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), ...base }));
  return out;
}

/** IEEE references, numbered in order of first citation. */
class Refs {
  constructor(library) {
    this.library = library;
    this.order = [];
  }
  cite(keys) {
    const nums = keys.map((k) => {
      if (!this.library[k]) throw new Error(`unknown reference: ${k}`);
      if (!this.order.includes(k)) this.order.push(k);
      return this.order.indexOf(k) + 1;
    });
    return nums.map((n) => `[${n}]`).join(", ");
  }
  list() {
    return this.order.map((k, i) => ({ n: i + 1, text: this.library[k] }));
  }
}

/** PNG pixel size from the IHDR chunk. */
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

class Doc {
  constructor(library, pages = {}) {
    this.refs = new Refs(library);
    this.pages = pages;
    this.chapter = 0;
    this.fig = 0;
    this.tab = 0;
    this.toc = [];
    this.figures = [];
    this.tables = [];
    this.body = [];
  }
  page(key) {
    return this.pages[key] ?? "—";
  }
  p(text, opts = {}) {
    this.body.push(new Paragraph({ children: runs(text, this.refs, opts.run ?? {}), alignment: opts.align ?? AlignmentType.JUSTIFIED, spacing: opts.spacing, indent: opts.indent, keepNext: opts.keepNext }));
  }
  bullets(items, ref = "bullets") {
    for (const t of items) this.body.push(new Paragraph({ children: runs(t, this.refs), numbering: { reference: ref, level: 0 }, alignment: AlignmentType.JUSTIFIED, spacing: { after: 60 } }));
  }
  chapterHeading(title) {
    this.chapter += 1;
    this.fig = 0;
    this.tab = 0;
    const text = `Chapter ${this.chapter}: ${title}`;
    this.toc.push({ level: 1, num: String(this.chapter), title, key: text });
    this.body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun(text)] }));
  }
  plainHeading(title, tocLabel) {
    // References and appendices: start a page, listed in the contents without a chapter number.
    this.toc.push({ level: 1, num: "", title: tocLabel ?? title, key: title });
    this.body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun(title)] }));
  }
  h2(num, title) {
    const text = `${num} ${title}`;
    this.toc.push({ level: 2, num, title, key: text });
    this.body.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(text)] }));
  }
  h3(title) {
    this.body.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(title)] }));
  }
  figure(file, caption, widthIn = 6.2) {
    this.fig += 1;
    const label = `Figure ${this.chapter}.${this.fig}`;
    const { w, h } = pngSize(file);
    const width = Math.round(widthIn * 96);
    const height = Math.round((width * h) / w);
    this.body.push(new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 60, line: 240 }, children: [new ImageRun({ type: "png", data: fs.readFileSync(file), transformation: { width, height }, altText: { title: label, description: caption, name: path.basename(file) } })] }));
    this.body.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200, line: 276 }, children: [new TextRun({ text: `${label}: `, bold: true, size: 22 }), ...runs(caption, this.refs, { size: 22 })] }));
    this.figures.push({ label, caption, key: `${label}:` });
    return label;
  }
  /** Two figures side by side (widths in inches, summing to at most about 6.1), each with its own number. */
  figurePair(a, b) {
    const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
    const total = a.width + b.width;
    const cell = (f) => {
      this.fig += 1;
      const label = `Figure ${this.chapter}.${this.fig}`;
      const { w, h } = pngSize(f.file);
      const width = Math.round(f.width * 96);
      this.figures.push({ label, caption: f.caption, key: `${label}:` });
      return new TableCell({
        width: { size: Math.round((f.width / total) * CONTENT_DXA), type: WidthType.DXA },
        borders: { top: none, bottom: none, left: none, right: none },
        verticalAlign: VerticalAlign.BOTTOM,
        margins: { left: 60, right: 60 },
        children: [
          new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 60, line: 240 }, children: [new ImageRun({ type: "png", data: fs.readFileSync(f.file), transformation: { width, height: Math.round((width * h) / w) }, altText: { title: label, description: f.caption, name: path.basename(f.file) } })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120, line: 252 }, children: [new TextRun({ text: `${label}: `, bold: true, size: 20 }), ...runs(f.caption, this.refs, { size: 20 })] }),
        ],
      });
    };
    const left = cell(a);
    const right = cell(b);
    const wl = Math.round((a.width / total) * CONTENT_DXA);
    this.body.push(new Table({ width: { size: CONTENT_DXA, type: WidthType.DXA }, columnWidths: [wl, CONTENT_DXA - wl], rows: [new TableRow({ cantSplit: true, children: [left, right] })] }));
    this.body.push(new Paragraph({ spacing: { after: 80, line: 240 }, children: [] }));
  }
  /** Table with a caption above. widths are relative weights; header row shaded. */
  table(caption, header, rows, widths, opts = {}) {
    this.tab += 1;
    const label = `Table ${this.chapter}.${this.tab}`;
    this.body.push(new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 160, after: 80, line: 276 }, children: [new TextRun({ text: `${label}: `, bold: true, size: 22 }), ...runs(caption, this.refs, { size: 22 })] }));
    this.body.push(makeTable(header, rows, widths, this.refs, opts));
    this.body.push(new Paragraph({ spacing: { after: 120, line: 240 }, children: [] }));
    this.tables.push({ label, caption, key: `${label}:` });
    return label;
  }
  pageBreak() {
    this.body.push(new Paragraph({ pageBreakBefore: true, children: [] }));
  }
}

function makeTable(header, rows, widths, refs, opts = {}) {
  const total = widths.reduce((s, w) => s + w, 0);
  const cols = widths.map((w) => Math.floor((w / total) * CONTENT_DXA));
  cols[cols.length - 1] += CONTENT_DXA - cols.reduce((s, w) => s + w, 0);
  const size = opts.size ?? 20;
  const border = { style: BorderStyle.SINGLE, size: 4, color: "808080" };
  const borders = { top: border, bottom: border, left: border, right: border };
  const cell = (text, i, head) =>
    new TableCell({
      width: { size: cols[i], type: WidthType.DXA },
      borders,
      verticalAlign: VerticalAlign.CENTER,
      shading: head ? { type: ShadingType.CLEAR, color: "auto", fill: "DCE3EC" } : opts.shadeFirstCol && i === 0 ? { type: ShadingType.CLEAR, color: "auto", fill: "F3F5F8" } : undefined,
      margins: { top: opts.pad ?? 50, bottom: opts.pad ?? 50, left: 90, right: 90 },
      children: String(text).split("\n").map((line) => new Paragraph({ alignment: opts.align?.[i] ?? AlignmentType.LEFT, spacing: { after: 0, line: 252 }, children: runs(line, refs, { size, bold: head || undefined }) })),
    });
  return new Table({
    width: { size: CONTENT_DXA, type: WidthType.DXA },
    columnWidths: cols,
    rows: [
      ...(opts.noHeader ? [] : [new TableRow({ tableHeader: true, cantSplit: true, children: header.map((h, i) => cell(h, i, true)) })]),
      ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, i, false)) })),
    ],
  });
}

const headerBlock = () =>
  new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 0, line: 240 }, children: [new TextRun({ text: "SoCSE, RV University, Bengaluru - 59", size: 20 })] })] });
const footerBlock = () =>
  new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 0, line: 240 }, children: [new TextRun({ text: "| Page ", size: 20 }), new TextRun({ children: [PageNumber.CURRENT], size: 20 })] })] });
const emptyHeader = () => new Header({ children: [new Paragraph({ children: [] })] });
const emptyFooter = () => new Footer({ children: [new Paragraph({ children: [] })] });

module.exports = { AlignmentType, CONTENT_DXA, Doc, FONT, Paragraph, TextRun, emptyFooter, emptyHeader, footerBlock, headerBlock, makeTable, numbering, pngSize, runs, styles };
