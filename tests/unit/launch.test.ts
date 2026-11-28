import { describe, expect, it } from "vitest";
import { renderDigest, unsubscribeToken, verifyUnsubscribe } from "@/lib/digest/email";
import { scrub } from "@/lib/monitoring/errors";

/** Phase 12: digest email content, unsubscribe tokens, error scrubbing. */
describe("digest email", () => {
  const jobs = [
    { id: "j1", title: "Data Analyst <script>", company: "Synthetic & Co", place: "Pune", score: 82 },
    { id: "j2", title: "BI Developer", company: "Synthetic Labs", place: "Remote", score: 71 },
  ];
  it("escapes job text, links every job, carries the unsubscribe link in HTML and text", () => {
    const m = renderDigest({ firstName: "Asha", jobs, appUrl: "https://raasta.example", unsubscribeUrl: "https://raasta.example/unsubscribe?u=1&t=abc" });
    expect(m.subject).toBe("2 new jobs that fit you");
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("Data Analyst &lt;script&gt;");
    expect(m.html).toContain("Synthetic &amp; Co");
    expect(m.html).toContain('href="https://raasta.example/jobs/j1"');
    expect(m.html).toContain("unsubscribe?u=1&amp;t=abc");
    expect(m.text).toContain("Unsubscribe: https://raasta.example/unsubscribe?u=1&t=abc");
    expect(renderDigest({ firstName: "", jobs: jobs.slice(1), appUrl: "x", unsubscribeUrl: "y" }).subject).toBe("1 new job that fits you: BI Developer");
  });

  it("unsubscribe tokens are per user and per secret", () => {
    const t = unsubscribeToken("user-a", "s1");
    expect(t).toHaveLength(32);
    expect(verifyUnsubscribe("user-a", t, "s1")).toBe(true);
    expect(verifyUnsubscribe("user-b", t, "s1")).toBe(false);
    expect(verifyUnsubscribe("user-a", t, "s2")).toBe(false);
    expect(verifyUnsubscribe("user-a", "short", "s1")).toBe(false);
  });
});

describe("error scrubbing", () => {
  it("removes emails and phone numbers and caps length", () => {
    expect(scrub("Failed for asha.verma@example.com at +91 98765 43210")).toBe("Failed for [email] at [number]");
    expect(scrub("x".repeat(900))).toHaveLength(500);
    expect(scrub("TypeError: cannot read property id")).toBe("TypeError: cannot read property id");
  });
});
