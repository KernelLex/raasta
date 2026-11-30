import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    ".open-next/**",
    "supabase/functions/**",
    "test-results/**",
    "playwright-report/**",
    "cloudflare-env.d.ts",
    "extension/.wxt/**",
    "extension/.output/**",
  ]),
  // Dates go through lib/format/date (fixed India time zone): locale formatting without a time zone shows a
  // different day on the server (UTC) and in the browser near midnight, and React reports a hydration mismatch.
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    ignores: ["lib/format/date.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        { property: "toLocaleDateString", message: "Use formatDate from @/lib/format/date (fixed time zone)." },
        { property: "toLocaleTimeString", message: "Use formatDate from @/lib/format/date (fixed time zone)." },
      ],
    },
  },
  // Report build scripts (CS3995 report, logbook, slides) are plain Node CommonJS run by hand, not app code.
  {
    files: ["report/build/**/*.js"],
    languageOptions: { sourceType: "commonjs" },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
]);

export default eslintConfig;
