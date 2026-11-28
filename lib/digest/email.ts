import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Daily "new jobs for you" email (BUILD.md Phase 12). Pure parts: the content, and the signed one-click unsubscribe
 * link (HMAC of the user id, so it works without signing in and can't be forged for someone else).
 */
export type DigestJob = { id: string; title: string; company: string; place: string; score: number };

export function unsubscribeToken(userId: string, secret: string): string {
  return createHmac("sha256", secret).update(`unsubscribe:${userId}`).digest("base64url").slice(0, 32);
}

export function verifyUnsubscribe(userId: string, token: string, secret: string): boolean {
  const expected = Buffer.from(unsubscribeToken(userId, secret));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function renderDigest(input: { firstName: string; jobs: DigestJob[]; appUrl: string; unsubscribeUrl: string }) {
  const n = input.jobs.length;
  const subject = n === 1 ? `1 new job that fits you: ${input.jobs[0].title}` : `${n} new jobs that fit you`;
  const hi = input.firstName ? `Hi ${input.firstName},` : "Hi,";
  const text = [
    hi,
    "",
    n === 1 ? "One new job matches what you're looking for:" : `${n} new jobs match what you're looking for:`,
    "",
    ...input.jobs.map((j) => `- ${j.title} at ${j.company}${j.place ? ` (${j.place})` : ""}, ${j.score}% match: ${input.appUrl}/jobs/${j.id}`),
    "",
    `See all your matches: ${input.appUrl}/jobs`,
    "",
    `Don't want these emails? Unsubscribe: ${input.unsubscribeUrl}`,
  ].join("\n");
  const rows = input.jobs
    .map(
      (j) =>
        `<tr><td style="padding:12px 0;border-bottom:1px solid #e7e0d5"><a href="${esc(`${input.appUrl}/jobs/${j.id}`)}" style="color:#2b2622;font-weight:600;text-decoration:none">${esc(j.title)}</a><div style="color:#6e655c;font-size:13px">${esc(j.company)}${j.place ? ` · ${esc(j.place)}` : ""} · ${j.score}% match</div></td></tr>`,
    )
    .join("");
  const html = `<!doctype html><html><body style="margin:0;background:#faf7f2;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#2b2622">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf7f2"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fffdf9;border:1px solid #e7e0d5;border-radius:12px"><tr><td style="padding:28px">
<div style="font-family:Georgia,serif;font-size:20px;margin-bottom:16px">Raasta</div>
<p style="margin:0 0 8px;font-size:15px">${esc(hi)}</p>
<p style="margin:0 0 8px;font-size:15px;color:#6e655c">${n === 1 ? "One new job matches what you're looking for." : `${n} new jobs match what you're looking for.`}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
<p style="margin:20px 0 0"><a href="${esc(`${input.appUrl}/jobs`)}" style="display:inline-block;background:#4a6b52;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:10px;font-size:14px">See all your matches</a></p>
</td></tr></table>
<p style="font-size:12px;color:#6e655c;margin:16px 0 0">You get this because you turned on job emails in Raasta. <a href="${esc(input.unsubscribeUrl)}" style="color:#6e655c">Unsubscribe</a></p>
</td></tr></table></body></html>`;
  return { subject, text, html };
}
