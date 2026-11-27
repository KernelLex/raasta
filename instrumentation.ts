// Runs once when the server boots: fail fast with a clear message if env is wrong (BUILD.md §4).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") {
    const { env } = await import("@/lib/env");
    env();
  }
}
