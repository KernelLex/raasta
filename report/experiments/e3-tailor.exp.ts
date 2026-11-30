import { it } from "vitest";
import { main } from "./e3-tailor";

// Runs experiment 3 under vitest (see vitest.config.mts for why). EXP_LIMIT=1 for a one-pair smoke test.
it("experiment 3: tailoring", async () => {
  await main();
});
