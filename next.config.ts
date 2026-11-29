import type { NextConfig } from "next";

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

// Cloudflare bindings for `next dev` only (D-005). Production builds on Vercel (D-023) or OpenNext never need the
// local Workers emulator, so it isn't started there.
if (process.env.NODE_ENV === "development" && !process.env.VERCEL) {
  void import("@opennextjs/cloudflare").then((m) => m.initOpenNextCloudflareForDev());
}
