"use client";

import { useState, type InputHTMLAttributes } from "react";
import { numberText, parseNumberText } from "@/lib/format/number";
import { Input } from "./field";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "inputMode"> & {
  value: number | null;
  onValueChange: (value: number | null) => void;
  /** Allow a decimal point (CGPA, years); whole numbers otherwise. Only changes the phone keyboard. */
  decimal?: boolean;
};

/**
 * A number field that keeps exactly what the person typed ("8.", "0.0", "") and reports the number it means (null
 * when empty, NaN when not a number, which validation then flags). Every number field uses this: storing the parsed
 * number on each keystroke and showing it back turns "8." into "8", so a decimal can never be typed.
 */
export function NumberInput({ value, onValueChange, decimal = false, ...props }: Props) {
  const [text, setText] = useState(() => numberText(value));
  const [reported, setReported] = useState<number | null>(value);
  // A value set from outside (not typed here) replaces the text; the typed text stays while it means the same number.
  if (!Object.is(value, reported)) {
    setReported(value);
    if (!Object.is(parseNumberText(text), value)) setText(numberText(value));
  }
  return (
    <Input
      {...props}
      type="text"
      inputMode={decimal ? "decimal" : "numeric"}
      value={text}
      onChange={(e) => {
        const next = parseNumberText(e.target.value);
        setText(e.target.value);
        setReported(next);
        onValueChange(next);
      }}
    />
  );
}
