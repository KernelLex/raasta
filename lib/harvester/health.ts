/**
 * Health alerts (BUILD.md §9A.7): a source that answers 200 OK but yields nothing it normally yields (parser
 * broke), fails three times in a row, or whose 24 h yield falls more than 60% below its 7-day average.
 * Pure, so a changed parser fixture is caught by a unit test in one cycle.
 */
export type HealthInput = {
  handle: string;
  kind: string;
  ok: boolean;
  parserSuspect: boolean;
  /** Items this source has ever yielded in one poll (0 = never produced anything yet). */
  bestItemsEver: number;
  consecutiveFailures: number;
  /** Items in the last 24 h and the average per day over the 7 days before. */
  yield24h?: number;
  yield7dDailyAvg?: number;
};
export type HealthAlert = { code: "parser_broke" | "failing" | "yield_drop"; message: string };

export function healthAlerts(h: HealthInput): HealthAlert[] {
  const out: HealthAlert[] = [];
  const name = `${h.kind} ${h.handle}`;
  if (h.ok && h.parserSuspect && h.bestItemsEver > 0) out.push({ code: "parser_broke", message: `${name}: the page loaded but nothing could be read from it. The site's layout may have changed.` });
  // Alert once, on the third failure in a row (not on every failure after it).
  if (!h.ok && h.consecutiveFailures === 3) out.push({ code: "failing", message: `${name}: failed 3 times in a row.` });
  if (h.yield7dDailyAvg !== undefined && h.yield24h !== undefined && h.yield7dDailyAvg >= 5 && h.yield24h < h.yield7dDailyAvg * 0.4) {
    out.push({ code: "yield_drop", message: `${name}: ${h.yield24h} items in 24 h against about ${Math.round(h.yield7dDailyAvg)} a day before.` });
  }
  return out;
}
