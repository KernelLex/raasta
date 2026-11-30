import { describe, expect, it } from "vitest";
import { formatDate } from "@/lib/format/date";

describe("formatDate (fixed India time zone)", () => {
  it("shows the India date for a time that is still the previous day in UTC", () => {
    // 20:30 UTC on 30 Nov is 02:00 on 1 Dec in India: the server and the browser must both say 1 Dec.
    expect(formatDate("2026-11-30T20:30:00Z")).toBe("1 Dec");
    expect(formatDate("2026-11-30T20:30:00Z", { day: "numeric", month: "long", year: "numeric" })).toBe("1 December 2026");
  });
  it("returns an empty string for missing or invalid dates", () => {
    expect(formatDate(null)).toBe("");
    expect(formatDate("")).toBe("");
    expect(formatDate("not a date")).toBe("");
  });
});
