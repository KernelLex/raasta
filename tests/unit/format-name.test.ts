import { describe, expect, it } from "vitest";
import { greetingName } from "@/lib/format/name";

describe("greetingName", () => {
  it("skips leading initials", () => {
    expect(greetingName("K N Thushaar Rangan")).toBe("Thushaar");
    expect(greetingName("A. P. J. Abdul Kalam")).toBe("Abdul");
    expect(greetingName("A.P.J. Abdul Kalam")).toBe("Abdul");
  });
  it("keeps ordinary first names and handles edge cases", () => {
    expect(greetingName("Amogh P A")).toBe("Amogh");
    expect(greetingName("Priya")).toBe("Priya");
    expect(greetingName("K N")).toBe("K");
    expect(greetingName("")).toBe("");
    expect(greetingName(null)).toBe("");
  });
});
