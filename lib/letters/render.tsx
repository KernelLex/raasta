import { Document as PdfDocument, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { Document, Packer, Paragraph, TextRun } from "docx";
import type { CoverLetterDoc } from "./core";

/** Cover letter files (BUILD.md §14/E1): one A4 page, Times, real text. The same content as the editor. */
export type LetterHeader = { name: string; contact: string; date: string; company: string; title: string };

const styles = StyleSheet.create({
  page: { paddingVertical: 56, paddingHorizontal: 64, fontFamily: "Times-Roman", fontSize: 11.5, lineHeight: 1.45, color: "#111111" },
  name: { fontFamily: "Times-Bold", fontSize: 18, marginBottom: 2 },
  contact: { fontSize: 10, color: "#444444", marginBottom: 22 },
  meta: { marginBottom: 14 },
  para: { marginBottom: 10 },
});

function LetterPdf({ doc, header }: { doc: CoverLetterDoc; header: LetterHeader }) {
  return (
    <PdfDocument title={`Cover letter - ${header.company}`} author={header.name}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.name}>{header.name}</Text>
        {header.contact ? <Text style={styles.contact}>{header.contact}</Text> : <View style={{ marginBottom: 22 }} />}
        <Text style={styles.meta}>{header.date}</Text>
        <Text style={styles.meta}>{`Re: ${header.title}, ${header.company}`}</Text>
        <Text style={styles.para}>{doc.greeting}</Text>
        {doc.paragraphs.map((p, i) => (
          <Text key={i} style={styles.para}>
            {p}
          </Text>
        ))}
        <Text style={{ marginTop: 6 }}>{doc.sign_off}</Text>
        <Text>{doc.name || header.name}</Text>
      </Page>
    </PdfDocument>
  );
}

export async function renderLetterPdf(doc: CoverLetterDoc, header: LetterHeader): Promise<Uint8Array> {
  const buf = await renderToBuffer(<LetterPdf doc={doc} header={header} />);
  return new Uint8Array(buf);
}

export async function renderLetterDocx(doc: CoverLetterDoc, header: LetterHeader): Promise<Uint8Array> {
  const font = "Times New Roman";
  const p = (text: string, opts: { bold?: boolean; size?: number; after?: number; color?: string } = {}) =>
    new Paragraph({ children: [new TextRun({ text, font, bold: opts.bold, size: opts.size ?? 23, color: opts.color })], spacing: { after: opts.after ?? 200 } });
  const children = [
    p(header.name, { bold: true, size: 36, after: 40 }),
    ...(header.contact ? [p(header.contact, { size: 20, color: "444444", after: 400 })] : []),
    p(header.date),
    p(`Re: ${header.title}, ${header.company}`),
    p(doc.greeting),
    ...doc.paragraphs.map((x) => p(x)),
    p(doc.sign_off, { after: 40 }),
    p(doc.name || header.name),
  ];
  const file = new Document({ creator: header.name, title: `Cover letter - ${header.company}`, sections: [{ properties: { page: { margin: { top: 1100, bottom: 1100, left: 1280, right: 1280 } } }, children }] });
  return new Uint8Array(await Packer.toBuffer(file));
}
