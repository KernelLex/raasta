import { createHash } from "node:crypto";
import { canonicalUrl, classifyLink } from "./links";

/**
 * Text helpers for harvested posts. Job channels write in "fancy" Unicode (𝗛𝗶𝗿𝗶𝗻𝗴 is Mathematical Bold), which
 * NFKC folds back to plain letters, so keyword rules, hashes and the model all see "Hiring".
 */
export function readableText(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[​-‍⁠﻿]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Lines that are a channel's own promotion, different in every channel that forwards the same post. */
const PROMO_LINE = /(join|follow|subscribe|share)\b.*\b(channel|group|telegram|whatsapp|instagram|us|page)|t\.me\/|chat\.whatsapp\.com|wa\.me\/|whatsapp\.com\/channel|@\w{4,}/i;

/** The post as it would read in any channel: no promo lines, handles, emojis or punctuation. */
export function normalizeForHash(text: string): string {
  return readableText(text)
    .split("\n")
    .filter((l) => !PROMO_LINE.test(l))
    .join(" ")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .slice(0, 1_500);
}

/**
 * content_hash (§9A.4 step 1): the same post forwarded to 40 channels gets one hash, so it's read once and the
 * other 39 become sightings. Channel-specific links (Telegram, WhatsApp, social) are left out of the hash.
 */
export function contentHash(text: string, links: string[]): string {
  const stable = links
    .filter((l) => !["telegram", "whatsapp", "social"].includes(classifyLink(l)))
    .map((l) => canonicalUrl(l))
    .filter(Boolean)
    .sort();
  return createHash("sha1").update(`${normalizeForHash(text)}|${stable.join(" ")}`).digest("hex");
}

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
// +91 98765 43210, 098765-43210, 9876543210, (080) 4123 4567; also other countries' long numbers.
const PHONE = /(?<!\w)(\+?\d{1,3}[\s-]?)?(\(?\d{2,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,5}(?!\w)/g;
const INVITE = /https?:\/\/(t\.me|telegram\.me|chat\.whatsapp\.com|wa\.me|whatsapp\.com)\/\S+/gi;

/** Phone numbers have 10+ digits (Indian mobiles and landlines with STD code). Runs of batch years are not phones. */
export function looksLikePhone(m: string): boolean {
  if (m.replace(/\D/g, "").length < 10) return false;
  return !/^\s*((19|20)\d{2}[\s,/&-]*)+$/.test(m);
}

/**
 * A post made safe to show as a job description (§9A.9): no phone numbers or email addresses of the people who
 * posted, no channel/WhatsApp invite links and no promo lines. The apply link is shown separately.
 */
export function scrubForDisplay(text: string): string {
  return readableText(text)
    .split("\n")
    .filter((l) => !PROMO_LINE.test(l))
    .join("\n")
    .replace(INVITE, "")
    .replace(EMAIL, "[email removed]")
    .replace(PHONE, (m) => (looksLikePhone(m) ? "[phone removed]" : m))
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
