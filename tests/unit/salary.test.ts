import { describe, expect, it, vi } from "vitest";
import type { RunDeps } from "@/lib/ai/run";
import { runSalaryExplain } from "@/lib/ai/tasks/salary-explain";
import { groundSalaryFigures, runSalaryWebData } from "@/lib/ai/tasks/salary-web-data";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import { askPosition, askToYearly, confidenceOf, explanationNumbersOk, formatPay, formatRange, summarize, toYearly, type SalaryPoint } from "@/lib/salary/core";
import { parseAdzunaHistogram, parseJSearchSalary } from "@/lib/salary/gather";

/** Phase 9 (BUILD.md §14/E2): every number has a source; confidence; INR as LPA. */
const point = (low: number, high: number, kind: SalaryPoint["source"]["kind"] = "posted", currency = "INR", weight = 1): SalaryPoint => ({ low, high, currency, weight, source: { kind, label: kind } });
const deps = (provider: ProviderCall): RunDeps => ({ checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 });

describe("formatting", () => {
  it("INR as LPA, other currencies as yearly amounts", () => {
    expect(formatPay(850_000, "INR")).toBe("₹8.5 LPA");
    expect(formatPay(1_000_000, "INR")).toBe("₹10 LPA");
    expect(formatPay(1_234_567, "INR")).toBe("₹12.3 LPA");
    expect(formatRange(600_000, 950_000, "INR")).toBe("₹6–9.5 LPA");
    expect(formatRange(800_000, 800_000, "INR")).toBe("₹8 LPA");
    expect(formatPay(85_400, "USD")).toBe("$85,000");
    expect(formatRange(40_000, 52_000, "GBP")).toBe("£40,000–£52,000");
    expect(askToYearly(8.5, "INR")).toBe(850_000);
    expect(askToYearly(90_000, "USD")).toBe(90_000);
  });

  it("periods become yearly amounts", () => {
    expect(toYearly(50_000, "per-month-salary")).toBe(600_000);
    expect(toYearly(40, "1 HOUR")).toBe(83_200);
    expect(toYearly(900_000, "year")).toBe(900_000);
    expect(toYearly(900_000, null)).toBe(900_000);
    expect(toYearly(10, "per-quarter")).toBeNull();
  });
});

describe("summary and confidence", () => {
  it("percentiles over midpoints, weighted, one currency only", () => {
    const s = summarize([point(400_000, 600_000), point(600_000, 800_000), point(800_000, 1_000_000), point(100, 200, "posted", "USD")], "INR")!;
    expect(s).toMatchObject({ n: 3, median: 700_000, currency: "INR", byKind: { posted: 3 } });
    expect(s.p25).toBe(600_000);
    expect(s.p75).toBe(800_000);
    expect(summarize([point(1, 2, "posted", "USD")], "INR")).toBeNull();
    expect(summarize([point(500_000, 500_000, "adzuna", "INR", 4)], "INR")!.n).toBe(4);
  });

  it("confidence: high needs 15+ mostly real data; web-only never high", () => {
    const many = (k: SalaryPoint["source"]["kind"], n: number) => Array.from({ length: n }, (_, i) => point(500_000 + i * 10_000, 700_000 + i * 10_000, k));
    expect(confidenceOf(summarize(many("posted", 16), "INR")!)).toBe("high");
    expect(confidenceOf(summarize(many("web", 20), "INR")!)).toBe("medium");
    expect(confidenceOf(summarize([...many("posted", 3), ...many("web", 1)], "INR")!)).toBe("medium");
    expect(confidenceOf(summarize(many("web", 3), "INR")!)).toBe("low");
    const s = summarize(many("posted", 16), "INR")!;
    expect([askPosition(100_000, s), askPosition(s.median, s), askPosition(5_000_000, s)]).toEqual(["below", "within", "above"]);
  });

  it("explanations may only use the numbers we computed", () => {
    const facts = ["Typical range: ₹6 LPA to ₹9.5 LPA", "Median: ₹7.5 LPA", "Based on 12 salaries"];
    expect(explanationNumbersOk("Most pay between ₹6 LPA and ₹9.5 LPA; the median is ₹7.5 LPA, from 12 salaries.", facts)).toBe(true);
    expect(explanationNumbersOk("Top earners make ₹15 LPA.", facts)).toBe(false);
  });
});

describe("sources", () => {
  it("Adzuna histogram buckets and JSearch estimates become sourced points", () => {
    const a = parseAdzunaHistogram({ histogram: { "200000": 3, "400000": 5, "600000": 2 } }, "INR", "https://www.adzuna.in/search?q=x");
    expect(a.map((p) => [p.low, p.high, p.weight])).toEqual([[200_000, 400_000, 3], [400_000, 600_000, 5], [600_000, 800_000, 2]]);
    expect(a.every((p) => p.source.kind === "adzuna" && p.source.url)).toBe(true);
    const j = parseJSearchSalary({ data: [{ min_salary: 50_000, max_salary: 70_000, salary_period: "MONTH", salary_currency: "INR", publisher_name: "Synthetic Pay" }, { min_salary: 1, max_salary: 2, salary_currency: "USD" }] }, "INR");
    expect(j).toEqual([{ low: 600_000, high: 840_000, currency: "INR", weight: 3, source: { kind: "jsearch", label: "Synthetic Pay (via JSearch)" } }]);
  });

  it("web figures survive only with a search-result URL and the right currency", () => {
    const pts = groundSalaryFigures(
      [
        { low: 6, high: 10, currency: "INR", period: "year", label: "too small", url: "https://a.example/x" },
        { low: 600_000, high: 1_000_000, currency: "INR", period: "year", label: "Survey A", url: "https://a.example/x/" },
        { low: 50_000, high: 60_000, currency: "INR", period: "month", label: "Survey B", url: "https://b.example/y" },
        { low: 900_000, high: 1_200_000, currency: "INR", period: "year", label: "Invented", url: "https://made-up.example" },
        { low: 70_000, high: 90_000, currency: "USD", period: "year", label: "Wrong currency", url: "https://b.example/y" },
      ],
      [{ url: "https://a.example/x", title: "A" }, { url: "https://b.example/y", title: "B" }],
      "INR",
    );
    expect(pts.map((p) => p.source.label)).toEqual(["Survey A", "Survey B"]);
    expect(pts[1]).toMatchObject({ low: 600_000, high: 720_000, source: { kind: "web", url: "https://b.example/y" } });
  });

  it("web data and explanation tasks: grounded, no user data in the search", async () => {
    const provider = vi.fn<ProviderCall>(async (route, req) =>
      req.system.includes("PUBLISHED salary")
        ? { text: JSON.stringify({ figures: [{ low: 500_000, high: 900_000, currency: "INR", period: "year", label: "Survey", url: "https://s.example" }] }), model: route.model, usage: emptyUsage(), stopReason: "end_turn", sources: [{ url: "https://s.example", title: "S" }] }
        : { text: JSON.stringify({ text: "Most offers sit between ₹6 LPA and ₹9 LPA, but some reach ₹20 LPA." }), model: route.model, usage: emptyUsage(), stopReason: "end_turn" },
    );
    const web = await runSalaryWebData({ role: "Data Analyst", place: "Pune, India", country: "IN", seniority: "entry", currency: "INR" }, "u1", deps(provider));
    expect(web.points).toHaveLength(1);
    expect(provider.mock.calls[0][1].messages[0].content).toBe("Role: Data Analyst\nPlace: Pune, India\nLevel: entry\nCurrency: INR");
    const stats = summarize([point(600_000, 600_000), point(900_000, 900_000)], "INR")!;
    const ex = await runSalaryExplain({ role: "Data Analyst", city: "Pune", country: "IN", seniority: "entry", stats, confidence: "low" }, "u1", deps(provider));
    expect(ex.text).not.toContain("20"); // an unsourced number → the plain sentence instead
    expect(ex.text).toContain("₹6.8 LPA");
  });
});
