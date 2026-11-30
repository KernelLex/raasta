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
  // Report build scripts (CS3995 report, logbook, slides) are plain Node CommonJS run by hand, not app code.
  {
    files: ["report/build/**/*.js"],
    languageOptions: { sourceType: "commonjs" },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
]);

export default eslintConfig;
