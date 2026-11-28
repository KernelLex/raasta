// Shared by the browser upload card and the server. Keep free of heavy imports.
export const PDF_MIME = "application/pdf";
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export type ResumeKind = "pdf" | "docx";

export function kindFromMime(mime: string): ResumeKind | null {
  if (mime === PDF_MIME) return "pdf";
  if (mime === DOCX_MIME) return "docx";
  return null;
}
