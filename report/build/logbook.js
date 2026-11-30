/**
 * Builds the Prompt Engineering Logbook (CS3995 deliverable 2) from logbook-data.js.
 *   node report/build/logbook.js
 * Each entry has the fields the project guidelines ask for: Prompt ID, objective, prompt text, AI tool/model,
 * generated output, refinements, observations and contribution to the final solution.
 */
const fs = require("fs");
const path = require("path");
const { AlignmentType, BorderStyle, Document, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType } = require("docx");
const K = require("./docxkit");
const { ENTRIES } = require("./logbook-data");

const OUT = path.resolve(__dirname, "../output");
const TITLE = "Raasta: A Grounded, Hallucination-Checked Prompt Engineering Pipeline for Resume Tailoring and Job Discovery";
const TEAM = "K N Thushaar Rangan (1RVU23BSC061) · Amogh P A (1RVU23BSC013) · Amogh P (1RVU23BSC012)";

const border = { style: BorderStyle.SINGLE, size: 4, color: "808080" };
const borders = { top: border, bottom: border, left: border, right: border };
const LABEL_W = 2100;
const VALUE_W = K.CONTENT_DXA - LABEL_W;
const para = (text, opts = {}) => new Paragraph({ alignment: opts.align ?? AlignmentType.LEFT, keepNext: opts.keepNext ?? true, keepLines: true, spacing: { after: 0, line: 264 }, children: [new TextRun({ text, size: opts.size ?? 21, bold: opts.bold, italics: opts.italics, font: opts.font })] });

function entryTable(e) {
  const row = (label, value, opts = {}) =>
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({ width: { size: LABEL_W, type: WidthType.DXA }, borders, verticalAlign: VerticalAlign.TOP, shading: { type: ShadingType.CLEAR, color: "auto", fill: "F3F5F8" }, margins: { top: 60, bottom: 60, left: 100, right: 100 }, children: [para(label, { bold: true, keepNext: opts.keepNext })] }),
        new TableCell({ width: { size: VALUE_W, type: WidthType.DXA }, borders, margins: { top: 60, bottom: 60, left: 100, right: 100 }, shading: opts.shade ? { type: ShadingType.CLEAR, color: "auto", fill: opts.shade } : undefined, children: [para(value, opts)] }),
      ],
    });
  return new Table({
    width: { size: K.CONTENT_DXA, type: WidthType.DXA },
    columnWidths: [LABEL_W, VALUE_W],
    rows: [
      new TableRow({ cantSplit: true, children: [new TableCell({ columnSpan: 2, width: { size: K.CONTENT_DXA, type: WidthType.DXA }, borders, shading: { type: ShadingType.CLEAR, color: "auto", fill: "DCE3EC" }, margins: { top: 60, bottom: 60, left: 100, right: 100 }, children: [para(`${e.id} · ${e.stage}`, { bold: true, size: 22 })] })] }),
      row("Prompt ID", e.id),
      row("Objective of the prompt", e.objective),
      row("Prompt text", e.prompt, { size: 20, shade: "FBFBF8" }),
      row("AI tool / model used", e.tool),
      row("Generated output (summary)", e.output),
      row("Refinements performed", e.refinements),
      row("Observations", e.observations),
      row("Contribution to the final solution", e.contribution, { keepNext: false }),
    ],
  });
}

const C = AlignmentType.CENTER;
const front = [
  new Paragraph({ alignment: C, spacing: { after: 60 }, children: [new TextRun({ text: "RV UNIVERSITY, BENGALURU-59", size: 30, bold: true })] }),
  new Paragraph({ alignment: C, spacing: { after: 240 }, children: [new TextRun({ text: "SCHOOL OF COMPUTER SCIENCE AND ENGINEERING", size: 26, bold: true })] }),
  new Paragraph({ alignment: C, spacing: { after: 120 }, children: [new TextRun({ text: "Prompt Engineering Logbook", size: 32, bold: true })] }),
  new Paragraph({ alignment: C, spacing: { after: 120 }, children: [new TextRun({ text: "CS3995 Prompt Engineering, Semester VII", size: 24 })] }),
  new Paragraph({ alignment: C, spacing: { after: 120 }, children: [new TextRun({ text: TITLE, size: 24, italics: true })] }),
  new Paragraph({ alignment: C, spacing: { after: 360 }, children: [new TextRun({ text: TEAM, size: 22 })] }),
  new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 160, line: 360 }, children: K.runs(`This logbook records the ${ENTRIES.length} significant prompts used in the project and how each evolved. Entries are grouped by stage: prompts used to build the platform with an AI coding agent, the production prompts inside Raasta (each lives in its own file under \`lib/ai/tasks\`), and the prompt variants compared in the four experiments reported in Chapter 6 of the project report. Every result quoted comes from a recorded run; the raw outputs are in \`report/experiments/results\`.`, { cite: () => "" }) }),
];
const summaryRows = ENTRIES.map((e) => [e.id, e.stage, e.objective, e.tool]);
const summary = K.makeTable(["ID", "Stage", "Objective", "Tool / model"], summaryRows, [0.7, 1.9, 4.2, 2.2], { cite: () => "" }, { size: 18, pad: 25 });

const body = [];
for (const e of ENTRIES) {
  body.push(entryTable(e));
  body.push(new Paragraph({ spacing: { after: 200 }, children: [] }));
}

const page = { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440, header: 720, footer: 720 } };
const doc = new Document({
  creator: "Raasta project team",
  title: "Prompt Engineering Logbook",
  styles: K.styles,
  numbering: K.numbering,
  sections: [
    { properties: { page }, headers: { default: K.headerBlock() }, footers: { default: K.footerBlock() }, children: [...front, new Paragraph({ alignment: C, spacing: { before: 120, after: 120 }, children: [new TextRun({ text: "Index of entries", bold: true, size: 24 })] }), summary] },
    { properties: { page }, headers: { default: K.headerBlock() }, footers: { default: K.footerBlock() }, children: body },
  ],
});
fs.mkdirSync(OUT, { recursive: true });
Packer.toBuffer(doc).then((buf) => {
  const file = path.join(OUT, "CS3995_Raasta_Prompt_Engineering_Logbook.docx");
  fs.writeFileSync(file, buf);
  console.log(`wrote ${file} · ${ENTRIES.length} entries`);
});
