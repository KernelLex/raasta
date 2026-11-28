import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";
import { ATS_MATCHES, WORKDAY_MATCHES } from "./src/ats";

/**
 * Raasta Chrome extension (BUILD.md §12.3), WXT + MV3.
 * srcDir is the repo root so `@/lib/...` means the same thing here as in the web app (WXT pins "@" to srcDir).
 * Auto-imports are off: everything is imported explicitly.
 */
const APP_URL = (process.env.WXT_APP_URL || "http://localhost:3000").replace(/\/$/, "");
const WORKDAY = process.env.WXT_WORKDAY === "true"; // 6b: best effort, behind a flag
const HOSTS = [...ATS_MATCHES, ...(WORKDAY ? WORKDAY_MATCHES : [])];

export default defineConfig({
  srcDir: "..",
  entrypointsDir: "extension/entrypoints",
  outDir: ".output",
  publicDir: "public",
  imports: false,
  modules: ["@wxt-dev/module-react"],
  vite: () => ({
    plugins: [tailwindcss()],
    define: { "import.meta.env.WXT_APP_URL": JSON.stringify(APP_URL), "import.meta.env.WXT_WORKDAY": JSON.stringify(String(WORKDAY)) },
  }),
  manifest: {
    name: "Raasta",
    description: "Fills job application forms with your details and tailored resume. You always click Submit.",
    permissions: ["storage", "sidePanel", "tabs"],
    host_permissions: [...HOSTS, `${APP_URL}/*`],
    action: { default_title: "Raasta" },
  },
});
