/**
 * The number a person typed: null when the field is empty, NaN when the text is not a number (so validation can say
 * so). A comma works as the decimal point ("8,5" is 8.5).
 */
export function parseNumberText(text: string): number | null {
  const t = text.trim().replace(",", ".");
  return t === "" ? null : Number(t);
}

/** The text to show for a stored number: empty for null or NaN. */
export const numberText = (value: number | null): string => (value === null || Number.isNaN(value) ? "" : String(value));
