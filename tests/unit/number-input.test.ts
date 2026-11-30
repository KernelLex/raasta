import { describe, expect, it } from "vitest";
import { numberText, parseNumberText } from "@/lib/format/number";
import { defaultPreferences, preferencesSchema } from "@/lib/preferences/schema";

const prefs = (extra: Record<string, unknown>) => ({ ...defaultPreferences(), target_titles: ["Software Engineer"], ...extra });
const issue = (extra: Record<string, unknown>, field: string) => {
  const r = preferencesSchema.safeParse(prefs(extra));
  return r.success ? null : (r.error.issues.find((i) => i.path[0] === field)?.message ?? null);
};

describe("number fields", () => {
  it("reads what people type, including a half-typed decimal", () => {
    expect(parseNumberText("8.")).toBe(8);
    expect(parseNumberText("8.5")).toBe(8.5);
    expect(parseNumberText(" 8,5 ")).toBe(8.5);
    expect(parseNumberText("")).toBeNull();
    expect(parseNumberText("abc")).toBeNaN();
    expect(numberText(null)).toBe("");
    expect(numberText(Number.NaN)).toBe("");
    expect(numberText(8.5)).toBe("8.5");
  });

  it("accepts a decimal CGPA and years of experience", () => {
    const r = preferencesSchema.safeParse(prefs({ cgpa: 8.5, years_experience: 1.5 }));
    expect(r.success && r.data.cgpa).toBe(8.5);
    expect(r.success && r.data.years_experience).toBe(1.5);
    const fromText = preferencesSchema.safeParse(prefs({ cgpa: "8,75" }));
    expect(fromText.success && fromText.data.cgpa).toBe(8.75);
  });

  it("explains a bad value in words people can act on", () => {
    expect(issue({ cgpa: 11 }, "cgpa")).toBe("Enter a number from 0 to 10");
    expect(issue({ cgpa: Number.NaN }, "cgpa")).toBe("Enter a number from 0 to 10");
    expect(issue({ notice_period_days: 30.5 }, "notice_period_days")).toBe("Enter a whole number from 0 to 365");
    expect(issue({ graduation_year: 2026.5 }, "graduation_year")).toBe("Enter a whole number from 1980 to 2040");
    expect(issue({ graduation_year: 2026 }, "graduation_year")).toBeNull();
  });
});
