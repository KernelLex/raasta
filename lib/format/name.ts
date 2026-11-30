/**
 * The name to greet someone by: the first word of their full name that isn't an initial. Many Indian names start
 * with initials ("K N Thushaar Rangan", "A. P. J. Abdul Kalam"), and greeting "Good morning, K" reads as a bug.
 * Falls back to the first word when every word is an initial. Application forms don't use this (the extension
 * splits first/last name its own way and lets the user edit it).
 */
export function greetingName(fullName: string | null | undefined): string {
  const words = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  const isInitial = (w: string) => /^[\p{L}]\.?$/u.test(w) || /^([\p{L}]\.){2,}$/u.test(w);
  return words.find((w) => !isInitial(w)) ?? words[0] ?? "";
}
