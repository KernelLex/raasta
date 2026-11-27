import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";

describe("cn", () => {
  it("keeps a text color next to a custom text size", () => {
    expect(cn("text-primary-foreground", "text-body")).toBe("text-primary-foreground text-body");
  });
  it("still lets a later size replace an earlier one", () => {
    expect(cn("text-body", "text-meta")).toBe("text-meta");
  });
});
