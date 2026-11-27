import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// cacheComponents is off on purpose: almost every page reads the signed-in user (DECISIONS.md D-007).
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

// Lets `next dev` use Cloudflare bindings locally (BUILD.md hosting change, DECISIONS.md D-005).
initOpenNextCloudflareForDev();
