import type { Ats } from "./ats";
import type { ScannedField } from "./fields";
import type { FillResult, FillValue } from "./fill";

/** Messages between the side panel, the content script and the background worker. */
export type ScanResult = { ats: Ats; url: string; job: { title: string; company: string; text: string }; fields: ScannedField[] };

export type ToContent =
  | { type: "raasta:scan" }
  | { type: "raasta:fill"; values: FillValue[]; overwrite?: boolean; resume?: { name: string; base64: string } | null; coverLetter?: { name: string; base64: string } | null };

export type ToBackground =
  | { type: "raasta:context"; tabId: number; jobId: string; versionId: string | null }
  | { type: "raasta:submitting" }
  | { type: "raasta:confirmed"; url: string };

export type Broadcast = { type: "raasta:logged"; tabId: number; applicationId: string } | { type: "raasta:page-changed"; tabId: number };

export type { FillResult };

export function toBase64(bytes: ArrayBuffer): string {
  let s = "";
  const u = new Uint8Array(bytes);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const u = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
