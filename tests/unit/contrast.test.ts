import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** BUILD.md §3A.6: every text/background token pair passes WCAG AA (4.5:1) in both themes. */
const css = readFileSync(path.resolve(__dirname, "../../lib/ui/tokens.css"), "utf8");

function block(selector: RegExp): Record<string, string> {
  const m = css.match(selector);
  if (!m) throw new Error(`token block not found: ${selector}`);
  return Object.fromEntries([...m[1].matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map(([, k, v]) => [k, v]));
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const themes = {
  light: block(/:root,\s*\.light\s*\{([^}]*)\}/),
  dark: block(/\.dark\s*\{([^}]*)\}/),
};

const TEXT = ["foreground", "muted-foreground", "primary", "warning", "destructive"];
const SURFACES = ["background", "card", "muted"];

describe.each(Object.entries(themes))("%s theme", (_name, t) => {
  for (const text of TEXT) {
    for (const surface of SURFACES) {
      it(`${text} on ${surface} ≥ 4.5:1`, () => {
        expect(contrast(t[text], t[surface])).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  it("primary-foreground on primary ≥ 4.5:1", () => {
    expect(contrast(t["primary-foreground"], t.primary)).toBeGreaterThanOrEqual(4.5);
  });
});
