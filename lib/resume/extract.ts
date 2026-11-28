import { extractText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";

import { type ResumeKind } from "./constants";

export { DOCX_MIME, MAX_UPLOAD_BYTES, PDF_MIME, kindFromMime, type ResumeKind } from "./constants";

export type Extracted = {
  kind: ResumeKind;
  text: string;
  pages: number | null;
  /** DOCX only: tables found in the document (deterministic, Word layout is lost in plain text). */
  hasTables: boolean | null;
};

export class UnreadableFileError extends Error {
  constructor(detail: string) {
    super(`Couldn't read the file: ${detail}`);
    this.name = "UnreadableFileError";
  }
}

/** Plain text out of a PDF (unpdf, works on Workers) or DOCX (mammoth). */
export async function extractResumeText(bytes: Uint8Array, kind: ResumeKind): Promise<Extracted> {
  try {
    if (kind === "pdf") {
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const { text, totalPages } = await extractText(pdf, { mergePages: true });
      return { kind, text: text.trim(), pages: totalPages, hasTables: null };
    }
    const buffer = Buffer.from(bytes);
    const [raw, html] = await Promise.all([mammoth.extractRawText({ buffer }), mammoth.convertToHtml({ buffer })]);
    return { kind, text: raw.value.trim(), pages: null, hasTables: /<table[\s>]/i.test(html.value) };
  } catch (err) {
    throw new UnreadableFileError(err instanceof Error ? err.name : "unknown");
  }
}
