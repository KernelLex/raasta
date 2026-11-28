import type { Instrumentation } from "next";

// Runs once when the server boots: fail fast with a clear message if env is wrong (BUILD.md §4).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") {
    const { env } = await import("@/lib/env");
    env();
  }
}

/** Server errors → app_errors (no bodies, no query strings, no PII). Shown on the admin dashboard. */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const { recordError } = await import("@/lib/monitoring/errors");
  await recordError({ kind: context.routeType, path: request.path, method: request.method, error: err });
};
