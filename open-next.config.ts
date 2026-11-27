import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No incremental cache yet: pages are dynamic per user. Add R2 caching later if needed.
export default defineCloudflareConfig({});
