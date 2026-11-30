/**
 * Every date the app shows is formatted in India time (the product's home time zone; crons use IST too).
 * A fixed time zone makes the server (UTC on Vercel) and the browser render the same text: without it, a time
 * near midnight shows a different day on each, and React reports a hydration mismatch (error #418).
 * ESLint forbids toLocaleDateString/toLocaleTimeString elsewhere so new code goes through here.
 */
export const APP_TIME_ZONE = "Asia/Kolkata";

const SHORT: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };

/** "1 Dec" by default; pass options for other shapes (year, time). Empty string for a missing or invalid date. */
export function formatDate(value: string | number | Date | null | undefined, options: Intl.DateTimeFormatOptions = SHORT): string {
  if (value === null || value === undefined || value === "") return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", { ...options, timeZone: APP_TIME_ZONE }).format(d);
}
